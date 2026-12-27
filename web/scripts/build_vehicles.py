"""
Sculpted Multi-Vehicle Builder for Sketch & Wreck: Stunt Lab (Blender 5.3.1)
Generates 6 brand-new distinct web-ready GLB models strictly inside:
  web/public/assets/models/

  1. veh_sedan.glb      — Normal 4-door touring sedan (flush glass, roof rails, mirrors, alloys)
  2. veh_supercar.glb   — Low V12 wedge hypercar (side intakes, louvered engine bay, active wing, quad pipes)
  3. veh_bike.glb       — Sport stunt motorcycle (exposed trellis frame, inline forks, fairing, twin exhaust, 2 wheels)
  4. veh_tractor.glb    — Farm utility tractor (giant lugged rear tires, small front tires, exhaust stack, cab roof)
  5. veh_ambulance.glb  — Rescue box ambulance (cab + medical box, red stripes, glowing siren bar, rear doors)
  6. veh_monster.glb    — Titan lifted Monster Truck (huge 0.66m knobby tires, tubular lift frame, rollbar, twin stacks)

Coordinate contract (glTF -> Three.js):
  Blender +X -> Three.js +X (forward!)
  Blender +Y -> Three.js -Z (left)
  Blender +Z -> Three.js +Y (up)
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

OUT_DIR = r"d:\hardik\Youtube playble\Sketch & Wreck Stunt Lab\web\public\assets\models"
os.makedirs(OUT_DIR, exist_ok=True)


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


def common_mats(primary=(0.8, 0.25, 0.1), stripe=(0.95, 0.92, 0.88), rim=(0.75, 0.78, 0.82)):
    return {
        "paint": make_mat("CarPaint_Primary", primary, metallic=0.58, roughness=0.22, coat=1.0),
        "stripe": make_mat("CarPaint_Stripe", stripe, metallic=0.22, roughness=0.28, coat=0.7),
        "trim": make_mat("CarTrim_Dark", (0.06, 0.07, 0.085), metallic=0.25, roughness=0.46),
        "glass": make_mat("CarGlass", (0.03, 0.055, 0.08), metallic=0.14, roughness=0.06, coat=1.0),
        "interior": make_mat("CarInterior_Dark", (0.025, 0.03, 0.035), metallic=0.04, roughness=0.9),
        "tire": make_mat("CarTire_Rubber", (0.07, 0.075, 0.082), metallic=0.05, roughness=0.86),
        "rim": make_mat("CarRim_Bronze", rim, metallic=0.9, roughness=0.22),
        "chrome": make_mat("CarExhaust_Chrome", (0.86, 0.88, 0.90), metallic=0.96, roughness=0.14),
        "disc": make_mat("CarBrake_Disc", (0.38, 0.40, 0.44), metallic=0.9, roughness=0.34),
        "caliper": make_mat("CarBrake_Caliper", (0.86, 0.16, 0.12), metallic=0.35, roughness=0.26, coat=0.8),
        "head": make_mat("CarLight_Head", (1.0, 0.96, 0.88), emission=(1.0, 0.92, 0.72), emission_strength=3.4),
        "tail": make_mat("CarLight_Tail", (1.0, 0.14, 0.10), emission=(1.0, 0.12, 0.08), emission_strength=3.2),
        "siren_red": make_mat("CarSiren_Red", (1.0, 0.12, 0.10), emission=(1.0, 0.10, 0.08), emission_strength=4.5),
        "siren_blue": make_mat("CarSiren_Blue", (0.12, 0.48, 1.0), emission=(0.12, 0.50, 1.0), emission_strength=4.5),
        "cyan": make_mat("CarAccent_Cyan", (0.12, 0.92, 0.88), emission=(0.12, 0.92, 0.88), emission_strength=2.2),
        "white": make_mat("CarPaint_White", (0.92, 0.94, 0.96), metallic=0.18, roughness=0.26, coat=0.85),
    }


def link_obj(name, mesh, mat=None):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def shade_smooth(obj, angle_deg=44.0):
    for p in obj.data.polygons:
        p.use_smooth = True
    mod = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(angle_deg)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def bevel_obj(obj, width=0.015, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(28)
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
        shade_smooth(obj, 46.0)
    box_uv(obj, 0.8)
    return obj


def make_cyl(name, center, r, depth, mat, rot=(0, 0, 0), verts=24, smooth=True, end_fill='NGON'):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=center, rotation=rot, end_fill_type=end_fill)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    if smooth:
        shade_smooth(obj, 55.0)
    box_uv(obj, 0.8)
    return obj


def make_loft(name, rings_pts, mat, smooth_angle=46.0):
    bm = bmesh.new()
    rings = [[bm.verts.new(Vector(p)) for p in pts] for pts in rings_pts]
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
    shade_smooth(obj, smooth_angle)
    box_uv(obj, 0.5)
    return obj


def build_wheel(name, center, is_left, r_out, width, m, spokes=5, knobby=False, centered=False):
    """Reusable hollow deep-dish wheel with optional aggressive knobby tread lugs (monster/tractor!)."""
    parent = bpy.data.objects.new(name, None)
    parent.location = center
    bpy.context.collection.objects.link(parent)

    r_rim = r_out * 0.62
    side_sign = 1.0 if is_left else -1.0

    # Lathed curved tire with cylindrical UVs
    prof = [
        (r_rim - 0.01, -width * 0.44),
        (r_rim + (r_out - r_rim) * 0.3, -width * 0.50),
        (r_out - r_out * 0.07, -width * 0.49),
        (r_out, -width * 0.40),
        (r_out,  width * 0.40),
        (r_out - r_out * 0.07,  width * 0.49),
        (r_rim + (r_out - r_rim) * 0.3,  width * 0.50),
        (r_rim - 0.01,  width * 0.44),
    ]
    bm = bmesh.new()
    segs = 32
    rings = []
    for s in range(segs):
        ang = (2 * math.pi * s) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        rings.append([bm.verts.new(Vector((r * ca, py, r * sa))) for r, py in prof])
    uv = bm.loops.layers.uv.verify()
    np = len(prof)
    for s in range(segs):
        s2 = (s + 1) % segs
        u0, u1 = s / segs * 4.0, (s + 1) / segs * 4.0
        for k in range(np):
            k2 = (k + 1) % np
            f = bm.faces.new([rings[s][k], rings[s2][k], rings[s2][k2], rings[s][k2]])
            v0, v1 = k / np, (k + 1) / np
            f.loops[0][uv].uv = (u0, v0)
            f.loops[1][uv].uv = (u1, v0)
            f.loops[2][uv].uv = (u1, v1)
            f.loops[3][uv].uv = (u0, v1)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    t_mesh = bpy.data.meshes.new(f"{name}_Tire")
    bm.to_mesh(t_mesh)
    bm.free()
    tire = link_obj(f"{name}_Tire", t_mesh, m["tire"])
    shade_smooth(tire, 55.0)
    tire.parent = parent

    # Aggressive knobby tread lugs for Monster Truck & Tractor!
    if knobby:
        lug_count = 14 if r_out > 0.5 else 10
        lug_h = r_out * 0.075
        for i in range(lug_count):
            a = (2 * math.pi * i) / lug_count
            lx, lz = math.cos(a) * (r_out + lug_h * 0.2), math.sin(a) * (r_out + lug_h * 0.2)
            lug = make_box(f"{name}_Lug_{i}", (lx, 0, lz), (lug_h, width * 0.84, r_out * 0.16), m["tire"], rot=(0, -a, 0), bevel=0.008, segs=1, smooth=False)
            lug.parent = parent

    # Hollow alloy barrel
    barrel = make_cyl(f"{name}_Barrel", (0, 0, 0), r_rim, width * 0.84, m["disc"], rot=(math.pi / 2, 0, 0), verts=28, end_fill='NOTHING')
    barrel.parent = parent

    # Outer lip + spokes on one side (both sides if centered motorcycle wheel!)
    sides = [1.0, -1.0] if centered else [side_sign]
    for sgn in sides:
        bpy.ops.mesh.primitive_torus_add(
            major_segments=32, minor_segments=10,
            major_radius=r_rim - 0.006, minor_radius=r_out * 0.045,
            location=(0, sgn * width * 0.40, 0), rotation=(math.pi / 2, 0, 0),
        )
        lip = bpy.context.active_object
        lip.name = f"{name}_Lip_{sgn}"
        lip.data.materials.append(m["chrome"])
        shade_smooth(lip, 65.0)
        lip.parent = parent

        sy = sgn * width * 0.34
        for i in range(spokes):
            ang = (2 * math.pi * i) / spokes
            rm = r_rim * 0.52
            sp = make_box(f"{name}_Spoke_{sgn}_{i}", (math.cos(ang) * rm, sy, math.sin(ang) * rm),
                          (r_rim * 0.82, width * 0.09, r_rim * 0.16), m["rim"], rot=(0, -ang, 0), bevel=0.005, segs=1)
            sp.parent = parent

        rotor = make_cyl(f"{name}_Rotor_{sgn}", (0, sgn * width * 0.16, 0), r_rim * 0.74, 0.022, m["disc"], rot=(math.pi / 2, 0, 0), verts=24)
        rotor.parent = parent
        if not knobby:
            cal = make_box(f"{name}_Cal_{sgn}", (-r_rim * 0.5, sgn * width * 0.21, 0.03), (r_rim * 0.38, width * 0.2, r_rim * 0.55), m["caliper"], rot=(0, -0.3, 0), bevel=0.008)
            cal.parent = parent

    if not centered:
        bp = make_cyl(f"{name}_Backplate", (0, -side_sign * width * 0.08, 0), r_rim - 0.01, 0.02, m["tire"], rot=(math.pi / 2, 0, 0), verts=24)
        bp.parent = parent

    hub = make_cyl(f"{name}_Hub", (0, 0 if centered else side_sign * width * 0.34, 0), r_rim * 0.28, 0.08 if not centered else width * 0.85, m["rim"], rot=(math.pi / 2, 0, 0), verts=18)
    hub.parent = parent


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", export_yup=True, export_apply=True,
        export_texcoords=True, export_normals=True, export_materials="EXPORT",
    )
    print(f"[OK] {filename}")


# ---------------------------------------------------------------------------
# 1. NORMAL 4-DOOR CITY SEDAN (veh_sedan.glb)
# ---------------------------------------------------------------------------
def build_sedan():
    reset_scene()
    m = common_mats(primary=(0.17, 0.42, 0.69), stripe=(0.92, 0.94, 0.96), rim=(0.66, 0.70, 0.76))

    body_st = [
        (-2.08, -0.18, 0.76, 0.14, 0.86, 0.44, 0.80, 0.47),
        (-1.60, -0.22, 0.84, 0.16, 0.92, 0.47, 0.85, 0.50),
        (-0.80, -0.22, 0.84, 0.16, 0.92, 0.48, 0.86, 0.50),
        ( 0.45, -0.22, 0.84, 0.15, 0.92, 0.46, 0.86, 0.49),
        ( 1.25, -0.22, 0.84, 0.14, 0.92, 0.42, 0.85, 0.46),
        ( 1.98, -0.20, 0.80, 0.08, 0.88, 0.34, 0.80, 0.38),
        ( 2.15, -0.16, 0.74, 0.02, 0.81, 0.24, 0.75, 0.28),
    ]
    make_loft("ChassisBody", [
        [(x, 0, zb), (x, hwb, zb + 0.04), (x, hwm, zm), (x, hwbl, zbl), (x, 0, zdc),
         (x, -hwbl, zbl), (x, -hwm, zm), (x, -hwb, zb + 0.04)]
        for x, zb, hwb, zm, hwm, zbl, hwbl, zdc in body_st
    ], m["paint"], 46.0)

    # Tall practical 4-door greenhouse cabin
    cab_st = [
        (-1.42, 0.49, 0.82, 0.51, 0.72),
        (-1.05, 0.49, 0.82, 0.92, 0.62),
        ( 0.28, 0.47, 0.82, 0.93, 0.61),
        ( 0.80, 0.45, 0.80, 0.48, 0.72),
    ]
    make_loft("Cabin_Glass", [
        [(x, 0, zb), (x, hwb - 0.04, zb), (x, hwr - 0.02, zr - 0.02), (x, 0, zr - 0.01),
         (x, -hwr + 0.02, zr - 0.02), (x, -hwb + 0.04, zb)]
        for x, zb, hwb, zr, hwr in cab_st
    ], m["glass"], 50.0)
    make_box("Roof_Cap", (-0.38, 0, 0.94), (1.38, 1.24, 0.06), m["paint"], bevel=0.02)
    for side in (-1, 1):
        make_box(f"RoofRail_{side}", (-0.38, side * 0.56, 0.98), (1.28, 0.045, 0.035), m["trim"], bevel=0.008)
        make_box(f"B_Pillar_{side}", (-0.36, side * 0.68, 0.70), (0.06, 0.045, 0.44), m["trim"], bevel=0.008)
        make_box(f"A_Pillar_{side}", (0.52, side * 0.66, 0.70), (0.055, 0.045, 0.42), m["paint"], rot=(0, -0.78, 0), bevel=0.008)
        make_box(f"C_Pillar_{side}", (-1.20, side * 0.66, 0.70), (0.10, 0.06, 0.42), m["paint"], rot=(0, 0.68, 0), bevel=0.01)
        make_box(f"Mirror_{side}", (0.48, side * 0.92, 0.52), (0.14, 0.16, 0.08), m["paint"], bevel=0.02)
        make_box(f"MirrorStalk_{side}", (0.50, side * 0.82, 0.49), (0.08, 0.12, 0.03), m["trim"], bevel=0.005)
        make_box(f"HandleF_{side}", (0.05, side * 0.89, 0.34), (0.15, 0.025, 0.03), m["chrome"], bevel=0.005)
        make_box(f"HandleR_{side}", (-0.75, side * 0.89, 0.34), (0.15, 0.025, 0.03), m["chrome"], bevel=0.005)
        make_box(f"Headlight_{side}", (2.13, side * 0.54, 0.15), (0.08, 0.34, 0.11), m["head"], bevel=0.012)
        make_box(f"Taillight_{side}", (-2.08, side * 0.54, 0.25), (0.08, 0.36, 0.12), m["tail"], bevel=0.012)

    make_box("FrontBumper", (2.16, 0, -0.04), (0.20, 1.66, 0.24), m["paint"], bevel=0.03)
    make_box("Grille", (2.21, 0, 0.10), (0.08, 0.72, 0.15), m["trim"], bevel=0.01)
    make_box("RearBumper", (-2.09, 0, -0.04), (0.18, 1.62, 0.24), m["paint"], bevel=0.03)
    make_cyl("Exhaust_R", (-2.16, -0.52, -0.13), 0.048, 0.16, m["chrome"], rot=(0, math.pi / 2, 0), verts=16)

    for ax, s, lbl in [(1.34, 1, "FL"), (1.34, -1, "FR"), (-1.34, 1, "RL"), (-1.34, -1, "RR")]:
        make_cyl(f"Well_{lbl}", (ax, s * 0.72, -0.22), 0.40, 0.36, m["interior"], rot=(math.pi / 2, 0, 0), verts=22)
        build_wheel(f"Wheel_{lbl}", (ax, s * 0.84, -0.26), s > 0, 0.36, 0.26, m, spokes=6)

    export_glb("veh_sedan.glb")


# ---------------------------------------------------------------------------
# 2. HYPER SUPERCAR (veh_supercar.glb)
# ---------------------------------------------------------------------------
def build_supercar():
    reset_scene()
    m = common_mats(primary=(0.78, 0.10, 0.14), stripe=(0.08, 0.09, 0.11), rim=(0.82, 0.85, 0.88))

    # Ultra-low wide exotic wedge body
    st = [
        (-2.14, -0.20, 0.84, 0.04, 0.98, 0.32, 0.90, 0.35),
        (-1.60, -0.23, 0.92, 0.06, 1.06, 0.36, 0.96, 0.39),
        (-0.85, -0.24, 0.90, 0.05, 1.04, 0.34, 0.94, 0.36),
        ( 0.15, -0.24, 0.88, 0.04, 1.00, 0.31, 0.92, 0.34),
        ( 1.25, -0.24, 0.90, 0.04, 1.02, 0.28, 0.92, 0.32),
        ( 1.98, -0.22, 0.84, -0.02, 0.94, 0.18, 0.84, 0.22),
        ( 2.24, -0.20, 0.72, -0.06, 0.80, 0.08, 0.72, 0.12),
    ]
    make_loft("ChassisBody", [
        [(x, 0, zb), (x, hwb, zb + 0.03), (x, hwm, zm), (x, hwbl, zbl), (x, 0, zdc),
         (x, -hwbl, zbl), (x, -hwm, zm), (x, -hwb, zb + 0.03)]
        for x, zb, hwb, zm, hwm, zbl, hwbl, zdc in st
    ], m["paint"], 50.0)

    # Low teardrop fighter-jet cockpit canopy
    can_st = [
        (-1.25, 0.36, 0.62, 0.39, 0.50),
        (-0.52, 0.35, 0.74, 0.68, 0.48),
        ( 0.18, 0.34, 0.75, 0.72, 0.49),
        ( 0.76, 0.32, 0.73, 0.52, 0.57),
        ( 1.12, 0.31, 0.70, 0.33, 0.62),
    ]
    make_loft("Canopy_Glass", [
        [(x, 0, zb), (x, hwb, zb), (x, hwr, zr), (x, 0, zr + 0.04), (x, -hwr, zr), (x, -hwb, zb)]
        for x, zb, hwb, zr, hwr in can_st
    ], m["glass"], 60.0)
    make_box("Roof_Spine", (-0.18, 0, 0.72), (0.76, 0.90, 0.055), m["paint"], bevel=0.018)
    # Center V12 louvered carbon engine cover + cyan accent strips!
    make_box("Engine_Cover", (-1.18, 0, 0.40), (1.05, 0.68, 0.06), m["trim"], rot=(0, -0.04, 0), bevel=0.012)
    for lx in (-1.45, -1.25, -1.05, -0.85):
        make_box(f"Engine_Louver_{lx}", (lx, 0, 0.43), (0.06, 0.56, 0.025), m["chrome"], rot=(0, 0.25, 0), bevel=0.004)

    # Low sculpted aero wing + center fins
    make_box("RearSpoiler", (-2.04, 0, 0.56), (0.34, 1.92, 0.038), m["trim"], rot=(0, -0.14, 0), bevel=0.008)
    for side in (-1, 1):
        make_box(f"WingStrut_{side}", (-2.00, side * 0.46, 0.45), (0.18, 0.03, 0.24), m["trim"], bevel=0.005)
        make_box(f"WingEnd_{side}", (-2.05, side * 0.96, 0.55), (0.38, 0.024, 0.16), m["paint"], bevel=0.006)
        # Massive side air intake blades
        make_box(f"SideIntake_{side}", (-0.52, side * 0.99, 0.08), (0.68, 0.14, 0.24), m["trim"], bevel=0.015)
        make_box(f"IntakeAccent_{side}", (-0.56, side * 1.04, 0.08), (0.48, 0.03, 0.035), m["cyan"], bevel=0.004)
        make_box(f"Mirror_{side}", (0.62, side * 0.94, 0.36), (0.16, 0.18, 0.06), m["paint"], bevel=0.016)
        # Blade LED headlights & rear laser lightbar
        make_box(f"HeadBlade_{side}", (2.14, side * 0.58, 0.11), (0.28, 0.30, 0.04), m["head"], rot=(0, 0.22, -side * 0.28), bevel=0.006)
        make_box(f"TailBlade_{side}", (-2.14, side * 0.56, 0.22), (0.04, 0.48, 0.055), m["tail"], bevel=0.006)

    # Low front carbon splitter & quad center exhaust cannons!
    make_box("FrontBumper", (2.20, 0, -0.22), (0.28, 1.84, 0.045), m["trim"], bevel=0.008)
    make_box("RearDiffuser", (-2.12, 0, -0.15), (0.18, 1.56, 0.18), m["trim"], bevel=0.01)
    for ey in (-0.24, -0.08, 0.08, 0.24):
        make_cyl(f"QuadExhaust_{ey}", (-2.19, ey, -0.14), 0.044, 0.16, m["chrome"], rot=(0, math.pi / 2, 0), verts=18)
        make_cyl(f"QuadBore_{ey}", (-2.26, ey, -0.14), 0.032, 0.04, m["interior"], rot=(0, math.pi / 2, 0), verts=14)

    for ax, s, r, w, lbl in [
        (1.38, 1, 0.35, 0.30, "FL"), (1.38, -1, 0.35, 0.30, "FR"),
        (-1.32, 1, 0.37, 0.36, "RL"), (-1.32, -1, 0.37, 0.36, "RR"),
    ]:
        make_cyl(f"Well_{lbl}", (ax, s * 0.74, -0.20), r + 0.05, 0.42, m["interior"], rot=(math.pi / 2, 0, 0), verts=22)
        build_wheel(f"Wheel_{lbl}", (ax, s * (0.88 if ax > 0 else 0.92), -0.22), s > 0, r, w, m, spokes=10)

    export_glb("veh_supercar.glb")


# ---------------------------------------------------------------------------
# 3. SPORT STUNT BIKE (veh_bike.glb — 2 centered inline wheels!)
# ---------------------------------------------------------------------------
def build_bike():
    reset_scene()
    m = common_mats(primary=(0.90, 0.72, 0.10), stripe=(0.08, 0.09, 0.11), rim=(0.24, 0.26, 0.30))

    # Main trellis frame & engine block
    make_box("EngineBlock", (0.02, 0, -0.10), (0.64, 0.32, 0.38), m["trim"], bevel=0.02)
    make_box("FuelTank", (0.18, 0, 0.20), (0.78, 0.36, 0.28), m["paint"], rot=(0, 0.14, 0), bevel=0.045, segs=3)
    make_box("FrontFairing", (0.68, 0, 0.19), (0.56, 0.36, 0.34), m["paint"], rot=(0, 0.36, 0), bevel=0.04, segs=3)
    make_box("Windscreen", (0.64, 0, 0.41), (0.34, 0.24, 0.22), m["glass"], rot=(0, 0.62, 0), bevel=0.02)
    make_box("Seat", (-0.28, 0, 0.14), (0.56, 0.28, 0.12), m["trim"], bevel=0.02)
    make_box("TailSection", (-0.64, 0, 0.21), (0.56, 0.24, 0.16), m["paint"], rot=(0, -0.20, 0), bevel=0.025)
    make_box("TailLight", (-0.92, 0, 0.26), (0.06, 0.18, 0.055), m["tail"], bevel=0.008)
    make_box("HeadLight", (0.94, 0, 0.16), (0.08, 0.20, 0.10), m["head"], bevel=0.015)

    # Inverted gold front forks + handlebars + rear swingarm
    for side in (-1, 1):
        make_cyl(f"Fork_{side}", (0.80, side * 0.11, -0.02), 0.028, 0.68, m["rim"], rot=(0, -0.42, 0), verts=14)
        make_box(f"Swingarm_{side}", (-0.52, side * 0.13, -0.24), (0.88, 0.05, 0.08), m["chrome"], bevel=0.008)
        make_cyl(f"Handle_{side}", (0.56, side * 0.24, 0.34), 0.020, 0.26, m["trim"], rot=(math.pi / 2, 0, 0.25 * side), verts=12)
        # Upswept twin racing exhaust cannon
        make_cyl(f"Exhaust_{side}", (-0.56, side * 0.19, 0.02), 0.048, 0.66, m["chrome"], rot=(0, 1.32, 0), verts=16)

    # Continuous seated stunt rider torso + helmet tucked smoothly behind windscreen
    make_box("Rider_Torso", (-0.06, 0, 0.36), (0.44, 0.30, 0.32), m["trim"], rot=(0, 0.68, 0), bevel=0.06, segs=3)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=0.145, location=(0.12, 0, 0.59))
    helm = bpy.context.active_object
    helm.name = "Rider_Helmet"
    helm.data.materials.append(m["paint"])
    shade_smooth(helm, 65.0)
    make_box("Helmet_Visor", (0.24, 0, 0.59), (0.09, 0.22, 0.10), m["glass"], bevel=0.02)

    # Two centered inline motorcycle wheels!
    build_wheel("Wheel_F", ( 0.98, 0, -0.28), True, 0.34, 0.16, m, spokes=6, centered=True)
    build_wheel("Wheel_R", (-0.98, 0, -0.28), True, 0.34, 0.21, m, spokes=6, centered=True)

    export_glb("veh_bike.glb")


# ---------------------------------------------------------------------------
# 4. FARM UTILITY TRACTOR (veh_tractor.glb — small front + GIANT lugged rear!)
# ---------------------------------------------------------------------------
def build_tractor():
    reset_scene()
    m = common_mats(primary=(0.18, 0.54, 0.23), stripe=(0.95, 0.78, 0.14), rim=(0.92, 0.72, 0.12))

    # Heavy cast-iron chassis spine
    make_box("ChassisFrame", (0.10, 0, -0.10), (2.55, 0.76, 0.36), m["trim"], bevel=0.02)
    # Long sloped agricultural engine hood
    make_box("TractorHood", (0.62, 0, 0.34), (1.72, 0.84, 0.58), m["paint"], rot=(0, 0.06, 0), bevel=0.04, segs=2)
    make_box("HoodStripe", (0.62, 0, 0.34), (1.74, 0.86, 0.10), m["stripe"], rot=(0, 0.06, 0), bevel=0.008)
    make_box("FrontGrille", (1.48, 0, 0.30), (0.10, 0.70, 0.44), m["trim"], bevel=0.01)
    # Tall upright diesel chrome exhaust stack!
    make_cyl("ExhaustStack", (0.85, -0.34, 1.05), 0.055, 0.96, m["chrome"], verts=16)
    make_cyl("ExhaustFlap", (0.85, -0.34, 1.54), 0.072, 0.04, m["trim"], rot=(0, 0.35, 0), verts=14)

    # Boxed glass tractor cab + yellow safety roof + curved rear fenders!
    make_box("CabFloor", (-0.82, 0, 0.24), (1.16, 1.18, 0.14), m["trim"], bevel=0.015)
    make_box("CabGlass", (-0.82, 0, 0.82), (1.08, 1.10, 1.02), m["glass"], bevel=0.02)
    make_box("CabRoof", (-0.82, 0, 1.38), (1.30, 1.32, 0.14), m["paint"], bevel=0.03)
    make_box("CabBeacon", (-0.82, 0, 1.50), (0.14, 0.14, 0.14), m["stripe"], bevel=0.02)

    for side in (-1, 1):
        make_box(f"CabPillarF_{side}", (-0.30, side * 0.56, 0.82), (0.08, 0.08, 1.08), m["trim"], bevel=0.008)
        make_box(f"CabPillarR_{side}", (-1.34, side * 0.56, 0.82), (0.08, 0.08, 1.08), m["trim"], bevel=0.008)
        # Wide rounded rear wheel fender over giant rear tires
        make_box(f"RearFender_{side}", (-1.04, side * 0.96, 0.58), (0.98, 0.52, 0.14), m["paint"], bevel=0.03)
        make_box(f"HeadLight_{side}", (1.50, side * 0.26, 0.42), (0.08, 0.16, 0.12), m["head"], bevel=0.015)
        make_box(f"TailLight_{side}", (-1.40, side * 0.72, 0.58), (0.06, 0.16, 0.10), m["tail"], bevel=0.01)

    # Small steered front wheels + GIANT lugged rear tractor wheels!
    build_wheel("Wheel_FL", ( 1.24,  0.78, -0.34), True,  0.30, 0.24, m, spokes=5, knobby=True)
    build_wheel("Wheel_FR", ( 1.24, -0.78, -0.34), False, 0.30, 0.24, m, spokes=5, knobby=True)
    build_wheel("Wheel_RL", (-1.04,  0.96, -0.06), True,  0.58, 0.46, m, spokes=6, knobby=True)
    build_wheel("Wheel_RR", (-1.04, -0.96, -0.06), False, 0.58, 0.46, m, spokes=6, knobby=True)

    export_glb("veh_tractor.glb")


# ---------------------------------------------------------------------------
# 5. RESCUE AMBULANCE (veh_ambulance.glb — flashing red/blue roof siren bar!)
# ---------------------------------------------------------------------------
def build_ambulance():
    reset_scene()
    m = common_mats(primary=(0.93, 0.94, 0.96), stripe=(0.86, 0.15, 0.15), rim=(0.64, 0.68, 0.72))

    # Forward cab
    make_box("CabBody", (1.30, 0, 0.24), (1.42, 1.88, 0.92), m["paint"], bevel=0.04, segs=2)
    make_box("HoodSlope", (1.92, 0, 0.08), (0.72, 1.82, 0.56), m["paint"], rot=(0, 0.28, 0), bevel=0.04)
    make_box("CabWindshield", (1.68, 0, 0.66), (0.36, 1.66, 0.52), m["glass"], rot=(0, -0.58, 0), bevel=0.015)
    make_box("CabSideGlass", (1.28, 0, 0.66), (0.88, 1.90, 0.44), m["glass"], bevel=0.015)
    make_box("CabRoof", (1.20, 0, 0.98), (1.06, 1.82, 0.22), m["paint"], bevel=0.03)

    # Tall medical rescue box module behind cab
    make_box("MedicalBox", (-0.82, 0, 0.62), (2.94, 2.04, 1.56), m["paint"], bevel=0.04, segs=2)
    # Iconic horizontal red emergency stripe wrapping the rescue box
    make_box("RedStripe", (-0.82, 0, 0.44), (2.97, 2.07, 0.22), m["stripe"], bevel=0.01)
    # Red cross medical emblem on BOTH sides & rear!
    for side in (-1, 1):
        make_box(f"CrossV_{side}", (-0.82, side * 1.035, 0.88), (0.14, 0.03, 0.42), m["stripe"], bevel=0.004)
        make_box(f"CrossH_{side}", (-0.82, side * 1.035, 0.88), (0.42, 0.03, 0.14), m["stripe"], bevel=0.004)
        make_box(f"RearWin_{side}", (-2.28, side * 0.42, 0.86), (0.04, 0.54, 0.42), m["glass"], bevel=0.008)
        make_box(f"HeadLight_{side}", (2.28, side * 0.64, 0.04), (0.08, 0.34, 0.16), m["head"], bevel=0.012)
        make_box(f"TailLight_{side}", (-2.30, side * 0.86, 0.24), (0.06, 0.14, 0.42), m["tail"], bevel=0.008)
        make_box(f"Mirror_{side}", (1.58, side * 1.04, 0.54), (0.12, 0.16, 0.24), m["trim"], bevel=0.015)

    # Rear seam divider line for double ambulance doors
    make_box("DoorSeam", (-2.29, 0, 0.60), (0.04, 0.03, 1.44), m["trim"], bevel=0.004)

    # Heavy steel front rescue bumper + flashing RED & BLUE roof siren lightbar!
    make_box("FrontBumper", (2.28, 0, -0.18), (0.24, 1.98, 0.28), m["trim"], bevel=0.02)
    make_box("Grille", (2.26, 0, 0.06), (0.08, 0.92, 0.28), m["trim"], bevel=0.01)
    make_box("RearStep", (-2.34, 0, -0.14), (0.26, 1.98, 0.14), m["chrome"], bevel=0.01)
    make_box("SirenBase", (1.28, 0, 1.15), (0.24, 1.38, 0.08), m["trim"], bevel=0.01)
    make_box("SirenRed_L", (1.28,  0.42, 1.24), (0.20, 0.46, 0.14), m["siren_red"], bevel=0.02)
    make_box("SirenBlue_R", (1.28, -0.42, 1.24), (0.20, 0.46, 0.14), m["siren_blue"], bevel=0.02)

    for ax, s, lbl in [(1.52, 1, "FL"), (1.52, -1, "FR"), (-1.48, 1, "RL"), (-1.48, -1, "RR")]:
        make_cyl(f"Well_{lbl}", (ax, s * 0.80, -0.20), 0.43, 0.40, m["interior"], rot=(math.pi / 2, 0, 0), verts=22)
        build_wheel(f"Wheel_{lbl}", (ax, s * 0.92, -0.24), s > 0, 0.38, 0.28, m, spokes=6)

    export_glb("veh_ambulance.glb")


# ---------------------------------------------------------------------------
# 6. TITAN MONSTER TRUCK (veh_monster.glb — 0.66m huge knobby monster tires!)
# ---------------------------------------------------------------------------
def build_monster():
    reset_scene()
    m = common_mats(primary=(0.18, 0.20, 0.24), stripe=(0.94, 0.60, 0.02), rim=(0.90, 0.64, 0.10))

    # High lifted heavy-duty pickup body floating clearly above tubular monster chassis!
    make_box("PickupBody", (0.0, 0, 0.52), (4.18, 1.94, 0.62), m["paint"], bevel=0.04, segs=2)
    make_box("AccentStripe", (0.0, 0, 0.50), (4.20, 1.97, 0.12), m["stripe"], bevel=0.008)
    make_box("HoodBulge", (1.18, 0, 0.88), (1.18, 0.92, 0.16), m["stripe"], bevel=0.025)
    make_box("CabGlass", (0.12, 0, 1.12), (1.48, 1.72, 0.56), m["glass"], bevel=0.025)
    make_box("CabRoof", (0.04, 0, 1.44), (1.36, 1.78, 0.12), m["paint"], bevel=0.03)
    # Bed rollbar + angled rear kicker struts anchored cleanly from top bar straight down into rear bed!
    for side in (-1, 1):
        make_cyl(f"RollbarU_{side}", (-0.84, side * 0.72, 1.14), 0.045, 0.68, m["stripe"], verts=12)
        make_cyl(f"RollbarB_{side}", (-1.22, side * 0.72, 1.12), 0.042, 0.96, m["stripe"], rot=(0, 0.82, 0), verts=12)
        make_cyl(f"Stack_{side}", (-0.64, side * 0.86, 1.24), 0.062, 0.92, m["chrome"], verts=16)
        make_box(f"HeadLight_{side}", (2.10, side * 0.64, 0.56), (0.08, 0.36, 0.18), m["head"], bevel=0.015)
        make_box(f"TailLight_{side}", (-2.10, side * 0.72, 0.56), (0.08, 0.24, 0.32), m["tail"], bevel=0.015)
        # Lifted tubular suspension axles & coilover links connecting cab down to monster hubs!
        make_box(f"LiftRail_{side}", (0.0, side * 0.48, 0.06), (3.10, 0.14, 0.18), m["trim"], bevel=0.015)
        make_cyl(f"ShockF_{side}", (1.48, side * 0.86, 0.06), 0.055, 0.82, m["stripe"], verts=12)
        make_cyl(f"ShockR_{side}", (-1.48, side * 0.86, 0.06), 0.055, 0.82, m["stripe"], verts=12)

    make_cyl("RollbarTop", (-0.84, 0, 1.48), 0.048, 1.50, m["stripe"], rot=(math.pi / 2, 0, 0), verts=12)
    for ly in (-0.45, -0.15, 0.15, 0.45):
        make_box(f"RoofPod_{ly}", (-0.82, ly, 1.56), (0.12, 0.16, 0.12), m["head"], bevel=0.015)
    make_box("FrontBullbar", (2.16, 0, 0.42), (0.24, 1.98, 0.30), m["trim"], bevel=0.025)
    make_box("Grille", (2.11, 0, 0.58), (0.08, 0.96, 0.30), m["stripe"], bevel=0.01)
    make_box("FrontAxle", (1.48, 0, -0.34), (0.18, 2.38, 0.18), m["trim"], bevel=0.015)
    make_box("RearAxle", (-1.48, 0, -0.34), (0.18, 2.38, 0.18), m["trim"], bevel=0.015)

    # Towering 0.66m huge knobby monster tires!
    build_wheel("Wheel_FL", ( 1.48,  1.22, -0.34), True,  0.66, 0.52, m, spokes=6, knobby=True)
    build_wheel("Wheel_FR", ( 1.48, -1.22, -0.34), False, 0.66, 0.52, m, spokes=6, knobby=True)
    build_wheel("Wheel_RL", (-1.48,  1.22, -0.34), True,  0.66, 0.52, m, spokes=6, knobby=True)
    build_wheel("Wheel_RR", (-1.48, -1.22, -0.34), False, 0.66, 0.52, m, spokes=6, knobby=True)

    export_glb("veh_monster.glb")


if __name__ == "__main__":
    build_sedan()
    build_supercar()
    build_bike()
    build_tractor()
    build_ambulance()
    build_monster()
    print("[SUCCESS] Exported all 6 new sculpted vehicles!")
