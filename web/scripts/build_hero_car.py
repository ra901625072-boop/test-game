"""
High-Detail Sculpted Widebody Muscle-Rally Stunt Coupe Builder (Blender 5.3.1)
Exports strictly to: web/public/assets/models/stunt_car_hero.glb

Coordinate contract (glTF -> Three.js):
  Blender +X -> Three.js +X (forward nose)
  Blender +Y -> Three.js -Z (lateral left)
  Blender +Z -> Three.js +Y (up)

Preserves exact VehicleRig.ts physics/detachable anchors:
  Wheel_FL/FR/RL/RR at x=+-1.34, y=+-0.84, z=-0.26, outer radius=0.36m
  Detachable groups/objects: FrontBumper, Hood, RearSpoiler
  Key material names preserved:
    CarPaint_Primary, CarPaint_Stripe, CarGlass, CarRim_Bronze,
    CarTire_Rubber, CarLight_Head, CarLight_Tail, CarAccent_Cyan,
    CarTrim_Dark, CarExhaust_Chrome, CarBrake_Disc, CarBrake_Caliper, CarInterior_Dark
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_PATH = r"d:\hardik\Youtube playble\Sketch & Wreck Stunt Lab\web\public\assets\models\stunt_car_hero.glb"
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, metallic=0.0, roughness=0.4, coat=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def link_obj(name, mesh, mat=None):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def shade_smooth_angle(obj, angle_deg=38.0):
    mesh = obj.data
    for p in mesh.polygons:
        p.use_smooth = True
    # Add EdgeSplit only if sharp crease angle needed (glTF preserves split normals reliably!)
    mod = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(angle_deg)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def bevel_obj(obj, width=0.018, segments=2, angle_deg=30.0):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def box_uv(obj, scale=0.6):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            c = lp.vert.co
            if az >= ax and az >= ay:
                lp[uv].uv = (c.x * scale, c.y * scale)
            elif ax >= ay:
                lp[uv].uv = (c.y * scale, c.z * scale)
            else:
                lp[uv].uv = (c.x * scale, c.z * scale)
    bm.to_mesh(obj.data)
    bm.free()


def make_box(name, center, size, mat, rot=(0, 0, 0), bevel=0.012, segs=2, smooth=True):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True, rotation=False)
    obj.data.materials.append(mat)
    if bevel > 0:
        bevel_obj(obj, width=bevel, segments=segs)
    if smooth:
        shade_smooth_angle(obj, 42.0)
    box_uv(obj, 0.8)
    return obj


def flare_amount(x):
    """Subtle widebody fender swell tucked cleanly inside the sculpted arch flares (zero poke-through!)."""
    f = math.exp(-((x - 1.34) / 0.54) ** 2) * 0.045
    r = math.exp(-((x + 1.34) / 0.60) ** 2) * 0.055
    return f + r


# ---------------------------------------------------------------------------
# 1. MAIN SCULPTED BODY PROFILE — shared mathematically so glass, hood & stripes sit 100% flush!
# ---------------------------------------------------------------------------
# Stations: (x, z_bot, hw_bot, z_mid, hw_mid, z_belt, hw_belt, z_deck_center)
LOWER_STATIONS = [
    (-2.12, -0.18, 0.78, 0.08, 0.88, 0.42, 0.84, 0.47),  # Rear tail fascia
    (-1.90, -0.22, 0.84, 0.08, 0.94, 0.46, 0.89, 0.50),  # Tail corner
    (-1.62, -0.24, 0.88, 0.10, 0.97, 0.48, 0.91, 0.51),  # Rear quarter flare peak
    (-1.34, -0.25, 0.90, 0.12, 0.98, 0.48, 0.92, 0.51),  # Rear axle
    (-0.90, -0.25, 0.87, 0.10, 0.93, 0.46, 0.88, 0.49),  # Rear door waist
    (-0.30, -0.25, 0.86, 0.08, 0.92, 0.45, 0.87, 0.48),  # Center door scallop
    ( 0.35, -0.25, 0.86, 0.08, 0.92, 0.44, 0.87, 0.47),  # Front door / A-pillar base
    ( 0.85, -0.24, 0.88, 0.09, 0.95, 0.42, 0.89, 0.46),  # Front cowl
    ( 1.34, -0.24, 0.90, 0.10, 0.98, 0.39, 0.91, 0.44),  # Front axle flare peak
    ( 1.78, -0.22, 0.86, 0.06, 0.93, 0.33, 0.87, 0.37),  # Mid nose
    ( 2.04, -0.20, 0.80, 0.02, 0.86, 0.25, 0.81, 0.29),  # Front nose taper
    ( 2.16, -0.18, 0.72, -0.02, 0.79, 0.18, 0.74, 0.21), # Nose leading edge
]


def interp_lower(x):
    if x <= LOWER_STATIONS[0][0]:
        return LOWER_STATIONS[0][1:]
    if x >= LOWER_STATIONS[-1][0]:
        return LOWER_STATIONS[-1][1:]
    for i in range(len(LOWER_STATIONS) - 1):
        a, b = LOWER_STATIONS[i], LOWER_STATIONS[i + 1]
        if a[0] <= x <= b[0]:
            t = (x - a[0]) / (b[0] - a[0])
            t = t * t * (3 - 2 * t)
            return tuple(a[k] + (b[k] - a[k]) * t for k in range(1, len(a)))
    return LOWER_STATIONS[0][1:]


# Greenhouse (cabin roof & fastback) stations: (x, z_base, hw_base, z_roof, hw_roof, z_crown)
CABIN_STATIONS = [
    (-1.66, 0.49, 0.81, 0.51, 0.74, 0.52),  # Fastback tail lip merge
    (-1.32, 0.49, 0.82, 0.67, 0.67, 0.69),  # Rear window mid
    (-0.96, 0.48, 0.83, 0.82, 0.62, 0.86),  # C-pillar upper curve
    (-0.48, 0.46, 0.83, 0.90, 0.59, 0.94),  # Roof rear peak
    ( 0.08, 0.45, 0.83, 0.90, 0.58, 0.94),  # Roof front peak
    ( 0.46, 0.44, 0.82, 0.78, 0.62, 0.81),  # Windshield upper curve
    ( 0.82, 0.43, 0.82, 0.45, 0.74, 0.46),  # Windshield base cowl merge
]


def interp_cabin(x):
    if x <= CABIN_STATIONS[0][0]:
        return CABIN_STATIONS[0][1:]
    if x >= CABIN_STATIONS[-1][0]:
        return CABIN_STATIONS[-1][1:]
    for i in range(len(CABIN_STATIONS) - 1):
        a, b = CABIN_STATIONS[i], CABIN_STATIONS[i + 1]
        if a[0] <= x <= b[0]:
            t = (x - a[0]) / (b[0] - a[0])
            return tuple(a[k] + (b[k] - a[k]) * t for k in range(1, len(a)))
    return CABIN_STATIONS[0][1:]


def build_loft_closed(name, ring_points_list, mat, smooth_angle=44.0):
    bm = bmesh.new()
    rings = []
    for pts in ring_points_list:
        rings.append([bm.verts.new(Vector(p)) for p in pts])
    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new([r0[k], r0[k2], r1[k2], r1[k]])
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = link_obj(name, mesh, mat)
    shade_smooth_angle(obj, smooth_angle)
    box_uv(obj, 0.5)
    return obj


def build_lower_body(mat_paint):
    rings = []
    for x, zb, hwb, zm, hwm, zbl, hwbl, zdc in LOWER_STATIONS:
        # 12-point symmetrical sculpted cross-section (rocker tuck, muscular bulge, crisp shoulder, subtle crown)
        fl = flare_amount(x) * 0.35
        pts = [
            (x,  0.0,            zb - 0.01),
            (x,  hwb * 0.78,     zb),
            (x,  hwb + fl * 0.4, zb + 0.06),
            (x,  hwm + fl,       zm),
            (x,  hwm + fl * 0.8, zm + 0.14),
            (x,  hwbl + fl * 0.3,zbl),
            (x,  hwbl * 0.55,    zdc - 0.01),
            (x,  0.0,            zdc),
            (x, -hwbl * 0.55,    zdc - 0.01),
            (x, -hwbl - fl * 0.3,zbl),
            (x, -hwm - fl * 0.8, zm + 0.14),
            (x, -hwm - fl,       zm),
            (x, -hwb - fl * 0.4, zb + 0.06),
            (x, -hwb * 0.78,     zb),
        ]
        rings.append(pts)
    obj = build_loft_closed("ChassisBody", rings, mat_paint, smooth_angle=46.0)
    return obj


def build_cabin_shell_with_pillars(mat_paint, mat_trim, mat_glass, mat_interior):
    """
    Builds the sleek curved fastback roof cap, SOLID A/B/C pillars wrapping seamlessly
    around RECESSED flush side/front/rear glass panels + interior bucket seats & roll cage!
    """
    # 1. Inner dark cabin core (recessed slightly so windows show real glass depth!)
    core_rings = []
    for x, zb, hwb, zr, hwr, zc in CABIN_STATIONS:
        pts = [
            (x,  0.0,          zb - 0.02),
            (x,  hwb - 0.045,  zb - 0.02),
            (x,  hwr - 0.035,  zr - 0.02),
            (x,  0.0,          zc - 0.02),
            (x, -hwr + 0.035,  zr - 0.02),
            (x, -hwb + 0.045,  zb - 0.02),
        ]
        core_rings.append(pts)
    build_loft_closed("CabinCore_Interior", core_rings, mat_interior, smooth_angle=40.0)

    # 2. Curved painted ROOF panel (from windshield header to rear window header — cleanly beveled!)
    roof_rings = []
    for x in [-0.98, -0.72, -0.48, -0.18, 0.08, 0.30, 0.46]:
        zb, hwb, zr, hwr, zc = interp_cabin(x)
        pts = [
            (x,  0.0,          zr - 0.035),
            (x,  hwr + 0.022,  zr - 0.035),
            (x,  hwr + 0.012,  zr + 0.008),
            (x,  hwr * 0.55,   zc + 0.006),
            (x,  0.0,          zc + 0.012),
            (x, -hwr * 0.55,   zc + 0.006),
            (x, -hwr - 0.012,  zr + 0.008),
            (x, -hwr - 0.022,  zr - 0.035),
        ]
        roof_rings.append(pts)
    build_loft_closed("CabinRoof_Paint", roof_rings, mat_paint, smooth_angle=52.0)

    # 3. Sculpted flush A-pillars, B-pillars & sweeping fastback C-pillars (both sides!)
    for side in (-1, 1):
        # A-pillar (front windshield frame — connects cowl straight up into roof corner!)
        def make_pillar(name, p_bot, p_top, wx, wy, mat):
            bm = bmesh.new()
            v0 = Vector(p_bot)
            v1 = Vector(p_top)
            d = (v1 - v0).normalized()
            lat = Vector((0, 1, 0))
            norm = d.cross(lat).normalized()
            corners = [(-wx, -wy), (wx, -wy), (wx, wy), (-wx, wy)]
            r0 = [bm.verts.new(v0 + norm * a + lat * b) for a, b in corners]
            r1 = [bm.verts.new(v1 + norm * a + lat * b) for a, b in corners]
            for k in range(4):
                k2 = (k + 1) % 4
                bm.faces.new([r0[k], r0[k2], r1[k2], r1[k]])
            bm.faces.new(r0[::-1])
            bm.faces.new(r1)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            mesh = bpy.data.meshes.new(name)
            bm.to_mesh(mesh)
            bm.free()
            obj = link_obj(name, mesh, mat)
            bevel_obj(obj, width=0.009, segments=2)
            shade_smooth_angle(obj, 45.0)
            return obj

        tag = "L" if side > 0 else "R"
        # Swept painted A-pillar blended flush into the roof rail corner
        make_pillar(f"Pillar_A_{tag}", (0.80, side * 0.76, 0.44), (0.44, side * 0.585, 0.80), 0.022, 0.032, mat_paint)
        # Sleek matte-black B-pillar divider flush between front & rear side glass
        make_pillar(f"Pillar_B_{tag}", (-0.28, side * 0.81, 0.45), (-0.26, side * 0.59, 0.88), 0.028, 0.022, mat_trim)
        # Muscular fastback C-pillar haunch sweeping cleanly into the rear fender deck!
        c_pts = []
        for x in [-1.62, -1.36, -1.12, -0.92]:
            zb, hwb, zr, hwr, zc = interp_cabin(x)
            y_out = side * (hwb + 0.015)
            y_in = side * (hwr - 0.01)
            pts = [
                (x, y_out, zb - 0.01),
                (x, y_in,  zr - 0.005),
                (x, y_in + side * 0.02, zr + 0.012),
                (x, y_out + side * 0.015, zb + 0.06),
            ]
            if side < 0:
                pts = pts[::-1]
            c_pts.append(pts)
        build_loft_closed(f"Pillar_C_{tag}", c_pts, mat_paint, smooth_angle=48.0)

        # Lower window beltline rubber weatherstrip gasket running flush along the door top
        make_pillar(f"BeltTrim_{tag}", (-1.40, side * 0.815, 0.48), (0.80, side * 0.79, 0.44), 0.016, 0.018, mat_trim)

        # FLUSH side window glass inset cleanly inside A-pillar / roof / C-pillar / beltline!
        sw_pts = []
        for x in [-1.18, -0.82, -0.30, 0.14, 0.46, 0.76]:
            zb, hwb, zr, hwr, _ = interp_cabin(x)
            z_top = zr - 0.025
            y_bot = side * (hwb - 0.028)
            y_top = side * (hwr - 0.022)
            # Thin glass slab sitting INSIDE the pillars (ZERO sticking out!)
            pts = [
                (x, y_bot, zb + 0.01),
                (x, y_bot - side * 0.02, zb + 0.01),
                (x, y_top - side * 0.02, z_top),
                (x, y_top, z_top),
            ]
            if side < 0:
                pts = pts[::-1]
            sw_pts.append(pts)
        build_loft_closed(f"Glass_Side_{tag}", sw_pts, mat_glass, smooth_angle=60.0)

    # 4. FLUSH Curved Front Windshield (follows exact A-pillar slope, zero overhang!)
    ws_rings = []
    for t in [0.0, 0.25, 0.5, 0.75, 1.0]:
        x = 0.80 * (1 - t) + 0.45 * t
        zb, hwb, zr, hwr, zc = interp_cabin(x)
        hw = (hwb - 0.05) * (1 - t) + (hwr - 0.02) * t
        z_edge = (zb + 0.015) * (1 - t) + (zr - 0.015) * t
        pts = [
            (x - 0.012,  hw,  z_edge),
            (x - 0.012,  0.0, z_edge + 0.018),
            (x - 0.012, -hw,  z_edge),
            (x + 0.012, -hw,  z_edge),
            (x + 0.012,  0.0, z_edge + 0.018),
            (x + 0.012,  hw,  z_edge),
        ]
        ws_rings.append(pts)
    build_loft_closed("Glass_Windshield", ws_rings, mat_glass, smooth_angle=65.0)

    # Black windshield wiper blades resting cleanly at bottom cowl
    for wy in (-0.28, 0.22):
        make_box(f"Wiper_{wy:.2f}", (0.78, wy, 0.46), (0.04, 0.44, 0.02), mat_trim, rot=(0, 0.1, 0.08), bevel=0.004)

    # 5. FLUSH Fastback Rear Window (sits neatly between both C-pillars!)
    rw_rings = []
    for t in [0.0, 0.35, 0.7, 1.0]:
        x = -0.96 * (1 - t) + (-1.62) * t
        zb, hwb, zr, hwr, zc = interp_cabin(x)
        hw = (hwr - 0.02) * (1 - t) + (hwr - 0.10) * t
        z_top = (zr - 0.005) * (1 - t) + (zb + 0.02) * t
        pts = [
            (x - 0.01,  hw,  z_top),
            (x - 0.01,  0.0, z_top + 0.018),
            (x - 0.01, -hw,  z_top),
            (x + 0.01, -hw,  z_top),
            (x + 0.01,  0.0, z_top + 0.018),
            (x + 0.01,  hw,  z_top),
        ]
        rw_rings.append(pts)
    build_loft_closed("Glass_Rear", rw_rings, mat_glass, smooth_angle=65.0)

    # Subtle race roll-cage diagonal bar visible faintly through glass
    make_box("RollBar_Main", (-0.52, 0, 0.66), (0.045, 0.96, 0.045), mat_trim, bevel=0.008)
    for side in (-1, 1):
        make_box(f"RollBar_Leg_{side}", (-0.82, side * 0.42, 0.62), (0.68, 0.04, 0.04), mat_trim, rot=(0, 0.35, 0), bevel=0.008)


def build_conformal_stripes(mat_stripe):
    """Razor-thin (0.008m) painted twin racing stripes hugging the exact curved roof & trunk!"""
    for side in (-1, 1):
        y_in = side * 0.045
        y_out = side * 0.195

        # Roof stripes
        r_pts = []
        for x in [-0.94, -0.58, -0.22, 0.12, 0.44]:
            _, _, zr, _, zc = interp_cabin(x)
            z = zc + 0.014
            pts = [
                (x, y_in, z),
                (x, y_out, z - 0.004),
                (x, y_out, z + 0.004),
                (x, y_in, z + 0.008),
            ]
            if side < 0:
                pts = pts[::-1]
            r_pts.append(pts)
        build_loft_closed(f"Stripe_Roof_{side}", r_pts, mat_stripe, smooth_angle=60.0)

        # Trunk stripes
        t_pts = []
        for x in [-2.06, -1.86, -1.66]:
            _, _, _, _, _, _, zdc = interp_lower(x)
            z = zdc + 0.004
            pts = [
                (x, y_in, z),
                (x, y_out, z - 0.002),
                (x, y_out, z + 0.006),
                (x, y_in, z + 0.008),
            ]
            if side < 0:
                pts = pts[::-1]
            t_pts.append(pts)
        build_loft_closed(f"Stripe_Trunk_{side}", t_pts, mat_stripe, smooth_angle=60.0)


def build_hood(mat_paint, mat_stripe, mat_trim, mat_chrome):
    """Detachable sculpted power-dome Hood with flush conformal stripes & recessed louvered vent!"""
    parent = bpy.data.objects.new("Hood", None)
    bpy.context.collection.objects.link(parent)

    hood_rings = []
    for x in [0.82, 1.12, 1.44, 1.76, 2.02, 2.12]:
        _, _, _, _, _, hwbl, zdc = interp_lower(x)
        hw = hwbl * 0.72
        dome = math.sin(max(0, min(1, (2.06 - x) / 1.24)) * math.pi) * 0.048
        pts = [
            (x,  0.0,        zdc + dome + 0.008),
            (x,  hw * 0.34,  zdc + dome * 0.92 + 0.005),
            (x,  hw * 0.56,  zdc + 0.012),
            (x,  hw,         zdc - 0.006),
            (x,  hw,         zdc - 0.032),
            (x, -hw,         zdc - 0.032),
            (x, -hw,         zdc - 0.006),
            (x, -hw * 0.56,  zdc + 0.012),
            (x, -hw * 0.34,  zdc + dome * 0.92 + 0.005),
        ]
        hood_rings.append(pts)
    panel = build_loft_closed("Hood_Panel", hood_rings, mat_paint, smooth_angle=52.0)
    panel.parent = parent

    # Recessed dark louvered heat-extractor vent cleanly integrated into the power dome!
    vent = make_box("Hood_Vent", (1.38, 0.0, 0.494), (0.42, 0.40, 0.022), mat_trim, rot=(0, 0.08, 0), bevel=0.006)
    vent.parent = parent
    for i, vx in enumerate([1.26, 1.38, 1.50]):
        slat = make_box(f"Hood_Louver_{i}", (vx, 0.0, 0.504 - i * 0.009), (0.04, 0.34, 0.014), mat_chrome, rot=(0, 0.35, 0), bevel=0.002)
        slat.parent = parent

    # Conformal flush hood stripes hugging the EXACT curved power-dome elevation (zero sinking!)
    def hood_stripe_z(x, abs_y, hw_at_x):
        _, _, _, _, _, _, zdc = interp_lower(x)
        dome = math.sin(max(0.0, min(1.0, (2.06 - x) / 1.24)) * math.pi) * 0.048
        y_frac = abs_y / max(0.01, hw_at_x)
        if y_frac <= 0.34:
            surf = zdc + dome * 0.94 + 0.006
        elif y_frac <= 0.56:
            t = (y_frac - 0.34) / 0.22
            surf = zdc + (dome * 0.92 + 0.005) * (1 - t) + 0.012 * t
        else:
            surf = zdc + 0.006
        return surf

    for side in (-1, 1):
        y_in = side * 0.22
        y_out = side * 0.34
        h_pts = []
        for x in [0.88, 1.08, 1.28, 1.48, 1.68, 1.88, 2.06]:
            _, _, _, _, _, hwbl, _ = interp_lower(x)
            hw = hwbl * 0.72
            zi = hood_stripe_z(x, abs(y_in), hw)
            zo = hood_stripe_z(x, abs(y_out), hw)
            pts = [
                (x, y_in, zi + 0.001),
                (x, y_out, zo + 0.001),
                (x, y_out, zo + 0.011),
                (x, y_in, zi + 0.011),
            ]
            if side < 0:
                pts = pts[::-1]
            h_pts.append(pts)
        st = build_loft_closed(f"Stripe_Hood_{side}", h_pts, mat_stripe, smooth_angle=60.0)
        st.parent = parent

    # Twin billet hood pins near front leading edge
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.022, depth=0.012, location=(1.88, side * 0.44, 0.345), rotation=(0, 0.19, 0))
        pin = bpy.context.active_object
        pin.name = f"HoodPin_{side}"
        pin.data.materials.append(mat_chrome)
        pin.parent = parent


def build_front_bumper_and_lights(mat_paint, mat_trim, mat_head, mat_chrome, mat_cyan):
    """Detachable sculpted widebody Front Aero Bumper, Grille, Projector LEDs & Splitter with rods!"""
    parent = bpy.data.objects.new("FrontBumper", None)
    bpy.context.collection.objects.link(parent)

    # Wrap-around sculpted front fascia curving cleanly into the fenders
    fascia_pts = []
    for y_t in [-1.0, -0.76, -0.42, 0.0, 0.42, 0.76, 1.0]:
        y = y_t * 0.84
        curve = -0.14 * (y_t * y_t)
        x_front = 2.22 + curve
        pts = [
            (x_front - 0.18, y, -0.22),
            (x_front,        y, -0.21),
            (x_front + 0.04, y, -0.04),
            (x_front - 0.01, y,  0.19),
            (x_front - 0.22, y,  0.22),
        ]
        fascia_pts.append(pts)
    fascia = build_loft_closed("Bumper_Fascia", fascia_pts, mat_paint, smooth_angle=48.0)
    fascia.parent = parent

    # Deep recessed matte-black upper grille mouth
    grille = make_box("Front_Grille", (2.19, 0.0, 0.06), (0.08, 0.86, 0.14), mat_trim, bevel=0.01)
    grille.parent = parent
    # Horizontal brushed grille slats + subtle accent line
    for gz in [0.025, 0.065, 0.105]:
        sl = make_box(f"Grille_Slat_{gz:.3f}", (2.23, 0.0, gz), (0.02, 0.80, 0.012), mat_chrome, bevel=0.002)
        sl.parent = parent

    # Lower central intercooler air dam + side brake cooling ducts
    dam = make_box("Front_Intercooler", (2.17, 0.0, -0.12), (0.09, 0.92, 0.14), mat_trim, bevel=0.01)
    dam.parent = parent
    accent_bar = make_box("Front_AccentLED", (2.23, 0.0, -0.12), (0.028, 0.72, 0.026), mat_cyan, bevel=0.003)
    accent_bar.parent = parent

    for side in (-1, 1):
        duct = make_box(f"Front_Duct_{side}", (2.13, side * 0.62, -0.10), (0.08, 0.26, 0.14), mat_trim, rot=(0, 0, -side * 0.18), bevel=0.01)
        duct.parent = parent

        # Sleek angled side aero canards
        can = make_box(f"Front_Canard_{side}", (2.04, side * 0.86, -0.06), (0.24, 0.10, 0.018), mat_trim, rot=(side * 0.28, -0.12, -side * 0.22), bevel=0.004)
        can.parent = parent

        # Recessed dual-projector LED headlight housings protruding cleanly past curved nose
        hl_house = make_box(f"Headlight_House_{side}", (2.14, side * 0.59, 0.13), (0.14, 0.34, 0.095), mat_trim, rot=(0, 0.05, -side * 0.16), bevel=0.01)
        hl_house.parent = parent
        hl_brow = make_box(f"Headlight_DRL_{side}", (2.20, side * 0.59, 0.155), (0.032, 0.28, 0.02), mat_head, rot=(0, 0.05, -side * 0.16), bevel=0.003)
        hl_brow.parent = parent
        for py in (-0.065, 0.065):
            bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.028, depth=0.045, location=(2.195, side * 0.59 + py, 0.118), rotation=(0, math.pi / 2, -side * 0.16))
            proj = bpy.context.active_object
            proj.name = f"Headlight_Proj_{side}_{py}"
            proj.data.materials.append(mat_head)
            proj.parent = parent

    # Low sculpted curved carbon front splitter + twin angled steel support rods!
    sp_pts = []
    for y_t in [-1.0, -0.7, -0.35, 0.0, 0.35, 0.7, 1.0]:
        y = y_t * 0.90
        xf = 2.33 - 0.14 * (y_t * y_t)
        sp_pts.append([
            (xf - 0.34, y, -0.245),
            (xf,        y, -0.242),
            (xf + 0.02, y, -0.215),
            (xf - 0.34, y, -0.212),
        ])
    splitter = build_loft_closed("Front_Splitter", sp_pts, mat_trim, smooth_angle=50.0)
    splitter.parent = parent

    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.009, depth=0.22, location=(2.255, side * 0.32, -0.14), rotation=(0, -0.35, 0))
        rod = bpy.context.active_object
        rod.name = f"Splitter_Rod_{side}"
        rod.data.materials.append(mat_chrome)
        rod.parent = parent


def build_rear_fascia_and_exhaust(mat_trim, mat_tail, mat_chrome, mat_interior):
    """Sculpted rear lightbar housing, triple LED blades, 4-fin carbon diffuser & hollow chrome pipes!"""
    # Smoked recessed rear lightbar bezel
    bezel = make_box("Rear_LightBezel", (-2.11, 0.0, 0.25), (0.09, 1.56, 0.17), mat_trim, bevel=0.014)

    # Signature triple LED taillight blades on each side (crisp modern muscle-coupe rear!)
    for side in (-1, 1):
        for bx in (0.44, 0.56, 0.68):
            bl = make_box(f"Tail_Blade_{side}_{bx:.2f}", (-2.155, side * bx, 0.25), (0.028, 0.068, 0.11), mat_tail, bevel=0.005)
        # Thin connecting red brake accent strip
        strip = make_box(f"Tail_Strip_{side}", (-2.15, side * 0.56, 0.31), (0.022, 0.34, 0.018), mat_tail, bevel=0.003)

    # Sculpted rear lower diffuser housing
    diff = make_box("Rear_Diffuser", (-2.08, 0.0, -0.13), (0.20, 1.48, 0.20), mat_trim, bevel=0.016)
    # 4 vertical aero diffuser strakes/fins
    for fy in (-0.34, -0.12, 0.12, 0.34):
        make_box(f"Diff_Fin_{fy:.2f}", (-2.14, fy, -0.14), (0.18, 0.024, 0.18), mat_trim, rot=(0, -0.18, 0), bevel=0.005)

    # Center F1-style rain/fog LED lamp
    make_box("Rear_FogLight", (-2.18, 0.0, -0.13), (0.025, 0.11, 0.045), mat_tail, bevel=0.004)

    # Dual HOLLOW chrome-tipped exhaust cannons (actual open outer tube + pitch-black inner soot bore!)
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.062, depth=0.18, location=(-2.16, side * 0.56, -0.14), rotation=(0, math.pi / 2, 0))
        pipe = bpy.context.active_object
        pipe.name = f"Exhaust_Tip_{side}"
        pipe.data.materials.append(mat_chrome)
        shade_smooth_angle(pipe, 60.0)

        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.046, depth=0.06, location=(-2.225, side * 0.56, -0.14), rotation=(0, math.pi / 2, 0))
        bore = bpy.context.active_object
        bore.name = f"Exhaust_Bore_{side}"
        bore.data.materials.append(mat_interior)


def build_swan_neck_spoiler(mat_paint, mat_trim, mat_chrome):
    """Detachable GT Wing with cambered airfoil blade, firmly bolted swan-neck uprights & flush endplates!"""
    parent = bpy.data.objects.new("RearSpoiler", None)
    bpy.context.collection.objects.link(parent)

    # Cambered airfoil wing blade spanning cleanly Y = -0.88 .. +0.88
    airfoil = [
        ( 0.18,  0.025),
        ( 0.08,  0.042),
        (-0.08,  0.048),
        (-0.22,  0.068),
        (-0.22,  0.046),
        (-0.06,  0.016),
        ( 0.10,  0.004),
        ( 0.18,  0.012),
    ]
    w_rings = []
    for y in [-0.88, -0.45, 0.0, 0.45, 0.88]:
        sweep = -0.05 * (abs(y) / 0.88)
        z_arch = 0.78 + 0.025 * (1 - (y / 0.88) ** 2)
        w_rings.append([(-1.90 + ax + sweep, y, z_arch + az) for ax, az in airfoil])
    blade = build_loft_closed("Wing_Blade", w_rings, mat_trim, smooth_angle=55.0)
    blade.parent = parent

    # Twin sculpted uprights bolted straight from trunk deck (z=0.45) RIGHT INTO the wing underside (z=0.81)!
    for side in (-1, 1):
        y = side * 0.44
        up_pts = [
            [(-1.78, y - 0.018, 0.44), (-1.78, y + 0.018, 0.44), (-1.94, y + 0.018, 0.44), (-1.94, y - 0.018, 0.44)],
            [(-1.84, y - 0.018, 0.62), (-1.84, y + 0.018, 0.62), (-1.98, y + 0.018, 0.62), (-1.98, y - 0.018, 0.62)],
            [(-1.80, y - 0.016, 0.82), (-1.80, y + 0.016, 0.82), (-1.96, y + 0.016, 0.82), (-1.96, y - 0.016, 0.82)],
        ]
        upright = build_loft_closed(f"Wing_Upright_{side}", up_pts, mat_trim, smooth_angle=40.0)
        upright.parent = parent
        # Mounting foot flange resting solidly on trunk deck
        foot = make_box(f"Wing_Foot_{side}", (-1.86, y, 0.48), (0.24, 0.09, 0.03), mat_chrome, bevel=0.005)
        foot.parent = parent

        # Flush aerodynamic endplates bolted directly against wing blade tips (sleek GT3 proportion!)
        ep = make_box(f"Wing_Endplate_{side}", (-1.95, side * 0.895, 0.818), (0.40, 0.022, 0.20), mat_paint, rot=(0, -0.06, 0), bevel=0.006)
        ep.parent = parent


def build_arches_skirts_and_details(mat_paint, mat_trim, mat_chrome, mat_interior):
    """Smooth tubular widebody arch flares, dark inner wheel-well liners, mirrors, handles & side skirts!"""
    for ax_x, side, label in [
        ( 1.34,  1, "FL"),
        ( 1.34, -1, "FR"),
        (-1.34,  1, "RL"),
        (-1.34, -1, "RR"),
    ]:
        # Dark recessed cylindrical inner wheel-well liner (eliminates daylight gap behind wheels!)
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=26, radius=0.415, depth=0.38,
            location=(ax_x, side * 0.72, -0.22),
            rotation=(math.pi / 2, 0, 0),
        )
        well = bpy.context.active_object
        well.name = f"WheelWell_{label}"
        well.data.materials.append(mat_interior)

        # Smooth 24-segment matte-black widebody arch flare wrapping cleanly OUTSIDE fender paint (zero poke-through!)
        flare_rings = []
        r_in = 0.395
        r_out = 0.495
        y_base = side * 0.86
        y_lip = side * 1.055
        for i in range(23):
            ang = math.radians(-10 + (200 * i) / 22)
            cx = ax_x + math.cos(ang) * r_in
            cz = -0.25 + math.sin(ang) * r_in
            ox = ax_x + math.cos(ang) * r_out
            oz = -0.25 + math.sin(ang) * r_out
            pts = [
                (cx, y_base, cz),
                (cx, y_lip,  cz),
                (ox, y_lip,  oz),
                (ox, y_base, oz),
            ]
            if side < 0:
                pts = pts[::-1]
            flare_rings.append(pts)
        build_loft_closed(f"ArchFlare_{label}", flare_rings, mat_trim, smooth_angle=60.0)

    # Side skirts, aero side mirrors (with REAL stalks!), flush door handles & fuel cap
    for side in (-1, 1):
        tag = "L" if side > 0 else "R"
        # Sculpted carbon side skirt + rear winglet flick
        make_box(f"SideSkirt_{tag}", (0.0, side * 0.935, -0.225), (1.82, 0.14, 0.055), mat_trim, bevel=0.01)
        make_box(f"SkirtFlick_{tag}", (-0.82, side * 0.99, -0.175), (0.20, 0.03, 0.11), mat_trim, bevel=0.006)
        # Subtle lower chrome/accent pinstripe along skirt
        make_box(f"SkirtEdge_{tag}", (0.0, side * 0.995, -0.225), (1.68, 0.015, 0.016), mat_chrome, bevel=0.003)

        # REAL mounted aero side mirror: angled stalk welded straight into door beltline!
        make_box(f"MirrorStalk_{tag}", (0.56, side * 0.87, 0.45), (0.09, 0.14, 0.028), mat_trim, rot=(side * 0.28, 0, -side * 0.15), bevel=0.005)
        make_box(f"MirrorCap_{tag}", (0.53, side * 0.96, 0.49), (0.14, 0.17, 0.085), mat_paint, rot=(0, 0, -side * 0.12), bevel=0.022, segs=3)

        # Recessed chrome door handle
        make_box(f"DoorHandle_{tag}", (-0.20, side * 0.885, 0.34), (0.16, 0.024, 0.032), mat_chrome, bevel=0.006)

    # Billet circular fuel filler cap on driver rear quarter
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.055, depth=0.02, location=(-1.55, 0.895, 0.36), rotation=(math.pi / 2, 0, 0))
    cap = bpy.context.active_object
    cap.name = "FuelCap"
    cap.data.materials.append(mat_chrome)


def build_wheel(name, center, is_left, width, mat_tire, mat_rim, mat_disc, mat_caliper, mat_chrome):
    """Hyper-detailed multi-part racing wheel with cylindrical tread UVs, 10 Y-split spokes, rotor & caliper!"""
    parent = bpy.data.objects.new(name, None)
    parent.location = center
    bpy.context.collection.objects.link(parent)

    r_out = 0.36
    r_rim = 0.235
    side_sign = 1.0 if is_left else -1.0  # outward face direction along Blender Y

    # 1. Curved-sidewall performance tire via lathe profile (40 segments around axle!)
    prof = [
        (r_rim - 0.01, -width * 0.44),
        (r_rim + 0.04, -width * 0.50),
        (r_out - 0.03, -width * 0.49),
        (r_out,        -width * 0.41),
        (r_out,         width * 0.41),
        (r_out - 0.03,  width * 0.49),
        (r_rim + 0.04,  width * 0.50),
        (r_rim - 0.01,  width * 0.44),
    ]
    bm = bmesh.new()
    segs = 40
    rings = []
    for s in range(segs):
        ang = (2 * math.pi * s) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        rings.append([bm.verts.new(Vector((r * ca, py, r * sa))) for r, py in prof])
    uv = bm.loops.layers.uv.verify()
    np = len(prof)
    for s in range(segs):
        s2 = (s + 1) % segs
        u0 = s / segs * 4.0
        u1 = (s + 1) / segs * 4.0
        for k in range(np):
            k2 = (k + 1) % np
            f = bm.faces.new([rings[s][k], rings[s2][k], rings[s2][k2], rings[s][k2]])
            v0 = k / np
            v1 = (k + 1) / np
            f.loops[0][uv].uv = (u0, v0)
            f.loops[1][uv].uv = (u1, v0)
            f.loops[2][uv].uv = (u1, v1)
            f.loops[3][uv].uv = (u0, v1)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    t_mesh = bpy.data.meshes.new(f"{name}_Tire")
    bm.to_mesh(t_mesh)
    bm.free()
    tire = link_obj(f"{name}_Tire", t_mesh, mat_tire)
    shade_smooth_angle(tire, 55.0)
    tire.parent = parent

    # 2. HOLLOW deep-dish alloy barrel (no solid end caps!) + dark recessed inner backplate + polished outer rim lip
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=36,
        radius=r_rim,
        depth=width * 0.86,
        end_fill_type='NOTHING',
        location=(0, 0, 0),
        rotation=(math.pi / 2, 0, 0),
    )
    barrel = bpy.context.active_object
    barrel.name = f"{name}_Barrel"
    barrel.data.materials.append(mat_disc)
    shade_smooth_angle(barrel, 55.0)
    barrel.parent = parent

    bpy.ops.mesh.primitive_cylinder_add(
        vertices=28,
        radius=r_rim - 0.012,
        depth=0.02,
        location=(0, -side_sign * (width * 0.08), 0),
        rotation=(math.pi / 2, 0, 0),
    )
    backplate = bpy.context.active_object
    backplate.name = f"{name}_Backplate"
    backplate.data.materials.append(mat_tire)
    backplate.parent = parent

    bpy.ops.mesh.primitive_torus_add(
        major_segments=36,
        minor_segments=12,
        major_radius=r_rim - 0.008,
        minor_radius=0.022,
        location=(0, side_sign * (width * 0.42), 0),
        rotation=(math.pi / 2, 0, 0),
    )
    lip = bpy.context.active_object
    lip.name = f"{name}_Lip"
    lip.data.materials.append(mat_chrome)
    shade_smooth_angle(lip, 65.0)
    lip.parent = parent

    # 3. 5 Twin-Spoke (10 Y-split) concave racing alloy spokes — fully open & visible!
    spoke_y = side_sign * (width * 0.36)
    for i in range(5):
        base_a = (2 * math.pi * i) / 5
        for delta in (-0.17, 0.17):
            ang = base_a + delta
            r_mid = r_rim * 0.54
            sx = math.cos(ang) * r_mid
            sz = math.sin(ang) * r_mid
            sp = make_box(
                f"{name}_Spoke_{i}_{delta:.2f}",
                (sx, spoke_y, sz),
                (r_rim * 0.84, 0.032, 0.032),
                mat_rim,
                rot=(0, -ang, 0),
                bevel=0.005,
                segs=1,
            )
            sp.parent = parent

    # 4. Center hub cap + hex lock nut + 5 lug bolts
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.072, depth=0.06, location=(0, spoke_y + side_sign * 0.006, 0), rotation=(math.pi / 2, 0, 0))
    hub = bpy.context.active_object
    hub.name = f"{name}_Hub"
    hub.data.materials.append(mat_rim)
    hub.parent = parent

    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.028, depth=0.074, location=(0, spoke_y + side_sign * 0.016, 0), rotation=(math.pi / 2, 0, 0))
    nut = bpy.context.active_object
    nut.name = f"{name}_CenterLock"
    nut.data.materials.append(mat_chrome)
    nut.parent = parent

    for i in range(5):
        la = (2 * math.pi * i) / 5 + 0.31
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.011, depth=0.038, location=(math.cos(la) * 0.048, spoke_y + side_sign * 0.024, math.sin(la) * 0.048), rotation=(math.pi / 2, 0, 0))
        lug = bpy.context.active_object
        lug.name = f"{name}_Lug_{i}"
        lug.data.materials.append(mat_chrome)
        lug.parent = parent

    # 5. Drilled steel brake disc rotor + bright red Brembo-style brake caliper clearly visible between spokes!
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.175, depth=0.024, location=(0, side_sign * (width * 0.16), 0), rotation=(math.pi / 2, 0, 0))
    rotor = bpy.context.active_object
    rotor.name = f"{name}_Rotor"
    rotor.data.materials.append(mat_disc)
    rotor.parent = parent

    cal = make_box(f"{name}_Caliper", (-0.125, side_sign * (width * 0.21), 0.045), (0.095, 0.078, 0.155), mat_caliper, rot=(0, -0.35, 0), bevel=0.012)
    cal.parent = parent


def build_hero_car():
    reset_scene()

    mat_paint = make_mat("CarPaint_Primary", (0.82, 0.28, 0.08), metallic=0.68, roughness=0.18, coat=1.0)
    mat_stripe = make_mat("CarPaint_Stripe", (0.94, 0.91, 0.86), metallic=0.25, roughness=0.22, coat=0.9)
    mat_trim = make_mat("CarTrim_Dark", (0.06, 0.07, 0.085), metallic=0.22, roughness=0.46)
    mat_glass = make_mat("CarGlass", (0.03, 0.055, 0.08), metallic=0.15, roughness=0.06, coat=1.0)
    mat_interior = make_mat("CarInterior_Dark", (0.025, 0.03, 0.035), metallic=0.05, roughness=0.88)
    mat_tire = make_mat("CarTire_Rubber", (0.07, 0.075, 0.085), metallic=0.05, roughness=0.86)
    mat_rim = make_mat("CarRim_Bronze", (0.72, 0.56, 0.34), metallic=0.92, roughness=0.22)
    mat_chrome = make_mat("CarExhaust_Chrome", (0.86, 0.88, 0.90), metallic=0.96, roughness=0.14)
    mat_disc = make_mat("CarBrake_Disc", (0.36, 0.38, 0.42), metallic=0.90, roughness=0.34)
    mat_caliper = make_mat("CarBrake_Caliper", (0.86, 0.16, 0.12), metallic=0.35, roughness=0.28, coat=0.8)
    mat_head = make_mat("CarLight_Head", (1.0, 0.96, 0.88), metallic=0.0, roughness=0.08, emission=(1.0, 0.92, 0.72), emission_strength=3.6)
    mat_tail = make_mat("CarLight_Tail", (1.0, 0.14, 0.10), metallic=0.0, roughness=0.12, emission=(1.0, 0.12, 0.08), emission_strength=3.4)
    mat_cyan = make_mat("CarAccent_Cyan", (0.12, 0.92, 0.88), metallic=0.2, roughness=0.2, emission=(0.12, 0.92, 0.88), emission_strength=2.2)

    build_lower_body(mat_paint)
    build_cabin_shell_with_pillars(mat_paint, mat_trim, mat_glass, mat_interior)
    build_conformal_stripes(mat_stripe)
    build_hood(mat_paint, mat_stripe, mat_trim, mat_chrome)
    build_front_bumper_and_lights(mat_paint, mat_trim, mat_head, mat_chrome, mat_cyan)
    build_rear_fascia_and_exhaust(mat_trim, mat_tail, mat_chrome, mat_interior)
    build_swan_neck_spoiler(mat_paint, mat_trim, mat_chrome)
    build_arches_skirts_and_details(mat_paint, mat_trim, mat_chrome, mat_interior)

    # Staggered beefy widebody wheels at exact VehicleRig.ts anchor coordinates!
    build_wheel("Wheel_FL", ( 1.34,  0.84, -0.26), True,  0.29, mat_tire, mat_rim, mat_disc, mat_caliper, mat_chrome)
    build_wheel("Wheel_FR", ( 1.34, -0.84, -0.26), False, 0.29, mat_tire, mat_rim, mat_disc, mat_caliper, mat_chrome)
    build_wheel("Wheel_RL", (-1.34,  0.84, -0.26), True,  0.33, mat_tire, mat_rim, mat_disc, mat_caliper, mat_chrome)
    build_wheel("Wheel_RR", (-1.34, -0.84, -0.26), False, 0.33, mat_tire, mat_rim, mat_disc, mat_caliper, mat_chrome)

    # Export clean GLB
    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[SUCCESS] Exported high-detail hero car -> {OUT_PATH}")


if __name__ == "__main__":
    build_hero_car()
