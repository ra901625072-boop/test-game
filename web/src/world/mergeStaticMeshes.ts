import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function toFloat32Attribute(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  if (attr instanceof THREE.BufferAttribute && attr.array instanceof Float32Array && !attr.normalized) {
    return attr;
  }
  const { itemSize, count } = attr;
  const out = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    out[i * itemSize] = attr.getX(i);
    if (itemSize > 1) out[i * itemSize + 1] = attr.getY(i);
    if (itemSize > 2) out[i * itemSize + 2] = attr.getZ(i);
    if (itemSize > 3) out[i * itemSize + 3] = attr.getW(i);
  }
  return new THREE.BufferAttribute(out, itemSize);
}

/**
 * Merges static child meshes sharing the exact same material inside a group into one mesh
 * per material (preserving local transforms relative to `group`), dequantizing
 * `KHR_mesh_quantization` / interleaved attributes safely to Float32 before transforming.
 */
export function mergeStaticMeshesByMaterial(
  group: THREE.Object3D,
  skipPred?: (obj: THREE.Object3D) => boolean,
  disposeSource = false,
): void {
  group.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map<
    string,
    {
      material: THREE.Material;
      geos: THREE.BufferGeometry[];
      meshes: THREE.Mesh[];
      castShadow: boolean;
      receiveShadow: boolean;
    }
  >();

  const collect = (node: THREE.Object3D): void => {
    if (node !== group && skipPred?.(node)) return;
    if (node instanceof THREE.Mesh && !Array.isArray(node.material)) {
      const geo = node.geometry;
      if (geo && geo.attributes.position) {
        const key = `${node.material.uuid}|${node.castShadow ? 1 : 0}|${node.receiveShadow ? 1 : 0}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            material: node.material,
            geos: [],
            meshes: [],
            castShadow: node.castShadow,
            receiveShadow: node.receiveShadow,
          };
          buckets.set(key, bucket);
        }
        const src = geo.index ? geo.toNonIndexed() : geo;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', toFloat32Attribute(src.attributes.position).clone());
        if (src.attributes.normal) {
          g.setAttribute('normal', toFloat32Attribute(src.attributes.normal).clone());
        } else {
          g.computeVertexNormals();
        }
        if (src.attributes.uv) {
          g.setAttribute('uv', toFloat32Attribute(src.attributes.uv).clone());
        } else {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        }
        if (src !== geo) src.dispose();

        const relMat = new THREE.Matrix4().multiplyMatrices(invRoot, node.matrixWorld);
        g.applyMatrix4(relMat);
        bucket.geos.push(g);
        bucket.meshes.push(node);
      }
      return;
    }
    for (const child of node.children.slice()) collect(child);
  };

  collect(group);

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) {
      for (const g of bucket.geos) g.dispose();
      continue;
    }
    const merged = mergeGeometries(bucket.geos, false);
    for (const g of bucket.geos) g.dispose();
    if (!merged) continue;

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.name = `Merged_${bucket.material.name || 'Part'}`;
    for (const m of bucket.meshes) {
      m.parent?.remove(m);
      if (disposeSource) m.geometry.dispose();
    }
    group.add(mergedMesh);
  }
}
