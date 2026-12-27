import type { GraphicsQuality } from './SaveStore.ts';

export type GpuClass = 'flagship' | 'mid' | 'low' | 'software' | 'unknown';

export interface DeviceProfile {
  score: number; // 0..100 composite hardware capacity score
  recommendedQuality: GraphicsQuality;
  isMobile: boolean;
  gpuClass: GpuClass;
  gpuLabel: string;
  cores: number;
  memoryGb: number | null;
  maxTextureSize: number;
  saveData: boolean;
  effectiveConn: string | null;
  dpr: number;
}

const FLAGSHIP_GPU_RE =
  /\b(rtx|radeon\s*rx\s*(6|7|8|9)\d{3}|apple\s*m[1-9]|apple\s*gpu|adreno\s*(7[3-9]\d|8\d\d)|immortalis|mali-g7(15|20|25)|mali-g925|gtx\s*(1080|1660|1650\s*super)|arc\s*a[57]\d0)\b/i;
const MID_GPU_RE =
  /\b(gtx\s*(9\d0|10[567]\d|1650)|radeon\s*rx\s*(4\d0|5\d0|5[56]\d0)|iris\s*(xe|plus)|radeon\s*graphics|adreno\s*(6[2-9]\d|7[0-2]\d)|mali-g(6\d|7[678]|710|57|68)|vega\s*(8|10|11)|apple\s*a1[4-9])\b/i;
const LOW_GPU_RE =
  /\b(adreno\s*([1-5]\d\d|61\d)|mali-([gt]\d+|g3\d|g5[12])|powervr|intel.*hd\s*graphics\s*[2-5]\d0|uhd\s*graphics\s*(6[0-2]\d)|tegra|vivante|videocore)\b/i;
const SOFTWARE_GPU_RE = /\b(swiftshader|llvmpipe|software|angle.*basic\s*render|microsoft\s*basic)\b/i;

function normalizeGpuRaw(raw: string): string {
  return raw.replace(/\(TM\)|\(R\)/gi, '').replace(/\s+/g, ' ').trim();
}

function shortenGpuName(raw: string): string {
  if (!raw) return 'Generic GPU';
  const normalized = normalizeGpuRaw(raw);
  // Extract inner model name from Chrome ANGLE wrapper: "ANGLE (Vendor, Model (0x...) Direct3D11...)"
  const angleMatch = normalized.match(/ANGLE\s*\([^,]*,\s*([^,(]+)/i);
  const clean = (angleMatch ? angleMatch[1] : normalized)
    .replace(/\b(Direct3D\d+|OpenGL|ES|vs_\d_\d|ps_\d_\d|D3D\d+|Metal|Vulkan)\b.*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 28 ? `${clean.slice(0, 27).trim()}…` : clean || 'Generic GPU';
}

function classifyGpu(raw: string, isMobile: boolean): GpuClass {
  if (!raw) return 'unknown';
  const normalized = normalizeGpuRaw(raw);
  if (SOFTWARE_GPU_RE.test(normalized)) return 'software';
  if (FLAGSHIP_GPU_RE.test(normalized)) return 'flagship';
  if (MID_GPU_RE.test(normalized)) return 'mid';
  if (LOW_GPU_RE.test(normalized)) return 'low';
  return isMobile ? 'mid' : 'unknown';
}

/**
 * Reliable mobile/tablet touch-GPU detection for TBDR-safe defaults.
 */
export function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return coarse || uaMobile || (window.innerWidth <= 820 && navigator.maxTouchPoints > 0);
}

/**
 * Stage 1 instant hardware capability probe (< 2ms, zero async stalls, zero network calls).
 * Computes a 0..100 score and recommended initial graphics tier, similar to YouTube's Auto quality.
 */
export function probeDeviceProfile(gl: WebGLRenderingContext | WebGL2RenderingContext): DeviceProfile {
  const isMobile = detectIsMobile();
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean; effectiveType?: string };
  };

  let rawRenderer = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      rawRenderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    }
    if (!rawRenderer) {
      rawRenderer = String(gl.getParameter(gl.RENDERER) || '');
    }
  } catch {
    rawRenderer = '';
  }

  let maxTextureSize = 4096;
  try {
    maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  } catch {
    maxTextureSize = 4096;
  }

  const gpuClass = classifyGpu(rawRenderer, isMobile);
  const cores = Math.max(1, Number(nav.hardwareConcurrency) || 4);
  const memoryGb = typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : null;
  const saveData = Boolean(nav.connection?.saveData);
  const effectiveConn = nav.connection?.effectiveType ?? null;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);

  // Base hardware score (0..100)
  let score = isMobile ? 44 : 62;

  if (gpuClass === 'flagship') score += isMobile ? 22 : 28;
  else if (gpuClass === 'mid') score += isMobile ? 6 : 8;
  else if (gpuClass === 'low') score -= 24;
  else if (gpuClass === 'software') score -= 34;

  // CPU core count contribution
  if (cores >= 10) score += 10;
  else if (cores >= 8) score += 6;
  else if (cores <= 2) score -= 18;
  else if (cores <= 4) score -= 8;

  // RAM contribution (available on Chrome/Android)
  if (memoryGb !== null) {
    if (memoryGb >= 8) score += 8;
    else if (memoryGb >= 6) score += 4;
    else if (memoryGb <= 2) score -= 22;
    else if (memoryGb <= 3) score -= 14;
    else if (memoryGb <= 4) score -= 6;
  }

  // Texture size capability
  if (maxTextureSize < 4096) score -= 25;
  else if (maxTextureSize >= 16384 && !isMobile) score += 4;

  // Respect slow networks / data saver mode by starting conservatively
  if (saveData || effectiveConn === 'slow-2g' || effectiveConn === '2g') {
    score -= 26;
  } else if (effectiveConn === '3g') {
    score -= 10;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // Map score -> initial GraphicsQuality tier with strict safety caps
  let recommendedQuality: GraphicsQuality;
  if (gpuClass === 'software') {
    recommendedQuality = 'medium';
  } else if (score >= 78 && (isMobile || gpuClass === 'flagship')) {
    recommendedQuality = isMobile ? 'high' : 'ultra';
  } else if (score >= 54) {
    recommendedQuality = isMobile ? 'medium' : 'high';
  } else if (score >= 32) {
    recommendedQuality = 'medium';
  } else {
    recommendedQuality = 'low';
  }

  // Hard memory/data-saver ceilings so budget devices never stall on boot
  if (maxTextureSize < 4096 || (memoryGb !== null && memoryGb <= 2) || saveData) {
    recommendedQuality = 'low';
  } else if (memoryGb !== null && memoryGb <= 3 && (recommendedQuality === 'high' || recommendedQuality === 'ultra')) {
    recommendedQuality = 'medium';
  }

  return {
    score,
    recommendedQuality,
    isMobile,
    gpuClass,
    gpuLabel: shortenGpuName(rawRenderer),
    cores,
    memoryGb,
    maxTextureSize,
    saveData,
    effectiveConn,
    dpr: Number(dpr.toFixed(2)),
  };
}
