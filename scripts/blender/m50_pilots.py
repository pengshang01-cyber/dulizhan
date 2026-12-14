"""Edits used on the three M50 copies. Coordinates in the source meshes are metres.

In the project's saved Blender scene, run refine(pilot, imported_mesh). The result
is for factory review. The flame cup's mouth and height retain the old, unverified
envelope. No physical fold depth or stock thickness is inferred from a photograph.
"""
import math

import bpy
from mathutils import Vector


def clamp(x):
    return min(1.0, max(0.0, x))


def scene_material(mat, rgb, roughness, coating):
    # Display colours from the indicated patches in the review, not ink codes.
    def linear(c):
        s = c / 255.0
        return s / 12.92 if s <= .04045 else ((s + .055) / 1.055) ** 2.4

    color = tuple(linear(c) for c in rgb) + (1.0,)
    shader = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = 0
    shader.inputs["Coat Weight"].default_value = coating
    shader.inputs["Coat Roughness"].default_value = .26
    mat.diffuse_color = color


def recolor(ob, outer, inner, outer_finish, inner_finish):
    assert len(ob.material_slots) == 2
    for index, (rgb, finish) in enumerate(((outer, outer_finish), (inner, inner_finish))):
        scene_material(ob.material_slots[index].material, rgb, *finish)


def rolled(ob):
    mesh = ob.data
    h = max(v.co.z for v in mesh.vertices)
    foot = [math.hypot(v.co.x, v.co.y) for v in mesh.vertices if v.co.z < .000001]
    foot_radius = max(foot)
    lip_radius = max(math.hypot(v.co.x, v.co.y) for v in mesh.vertices)
    # Redistribute the existing folds, never add ridges to the photographed 24.
    # The surface stays continuous through both sides of the folded sheet.
    for v in mesh.vertices:
        co = v.co
        r = math.hypot(co.x, co.y)
        t = clamp(co.z / h)
        if r <= 0:
            continue
        mid = math.sin(math.pi * clamp((t - .07) / .84)) ** 2
        if mid > 0:
            envelope = foot_radius + (lip_radius - foot_radius) * t
            relief = min(0, r - envelope)
            scale = 1 + .29 * mid * relief / r
            co.x *= scale
            co.y *= scale
        # The measurements belong to the greaseproof 5039, not the PET 5039.
        gain = (1 - t) * (.025 / foot_radius) + t * (.034 / lip_radius)
        co.x *= gain
        co.y *= gain
        co.z *= .039 / h
    mesh.update()
    recolor(ob, (137, 113, 83), (160, 123, 74), (.66, 0), (.63, 0))


def square(ob):
    mesh = ob.data
    h = max(v.co.z for v in mesh.vertices)
    foot = [v.co.copy() for v in mesh.vertices if v.co.z < .000001]
    half_x = max(abs(p.x) for p in foot)
    half_y = max(abs(p.y) for p in foot)
    # The top ring already has six ridges per fan. Flatten the former inward
    # scallop at the foot of each straight panel; the creases stay in the corners.
    for v in mesh.vertices:
        p = v.co
        t = clamp(p.z / h)
        ax, ay = abs(p.x), abs(p.y)
        major, minor = max(ax, ay), min(ax, ay)
        if major == 0:
            continue
        flat = clamp((.64 - minor / major) / .32)
        side_weight = flat * (1 - t) ** 2
        shell = half_x if ax >= ay else half_y
        # Both sides receive the same displacement. The original inner and
        # outer sheets stay separate and meet along an unrolled paper edge.
        push = max(0, shell - major) * side_weight * .73
        if ax >= ay:
            p.x += math.copysign(push, p.x)
        else:
            p.y += math.copysign(push, p.y)
        bow = (1 - flat) * math.sin(math.pi*t) * .018
        p.x *= 1 + bow
        p.y *= 1 + bow
    mesh.update()
    recolor(ob, (75, 125, 60), (235, 236, 230), (.39, .19), (.32, .27))


def flame(ob):
    mesh = ob.data
    old = [v.co.copy() for v in mesh.vertices]
    height = max(p.z for p in old)
    foot = [p for p in old if p.z < .000001]
    radius = max(math.hypot(p.x, p.y) for p in foot)
    top_radius = max(math.hypot(p.x, p.y) for p in old)
    # Retrieve the original edge height as a function of angle. The height and
    # exposure of the four tips remain illustrative until a ruler photo exists.
    n = 224
    edge = [0.0] * n
    for p in old:
        if math.hypot(p.x, p.y) > radius * .95:
            idx = round(math.atan2(p.y, p.x) * n / math.tau) % n
            edge[idx] = max(edge[idx], p.z)
    assert min(edge) > 0 and height > 0

    positive_z = [p.z for p in old if p.z > .000001]
    skin = min(positive_z)  # Keep the display thickness of the old model.
    # The side photo favours the original outer envelope. The visible seams
    # end below the tips where the paper overlaps, not over the exposed points.
    lowest_valley = min(edge)
    verts, faces = [], []
    for corner in range(4):
        base = (corner + .10) * math.pi / 2
        last = None
        # A narrow lap below, opening diagonally into the surrounding sheet as
        # in 04-04-V01 and underside 04-04-P03. No added upright pleat count.
        for j in range(33):
            t = j / 32
            theta = base + (.36 * t ** 1.2 - .20) * math.pi / 2
            spread = (.10 + .32 * t) * math.pi / 2
            row = []
            for slope, relief in ((0, 0), (.032, 1), (.12, 2.2), (.42, 1.8), (.8, .7), (1, 0)):
                a = theta + spread * slope
                z = lowest_valley * (.017 + .978 * t)
                direction = Vector((math.cos(a), math.sin(a), 0))
                origin = direction * (top_radius * 1.8)
                origin.z = z
                hit, surface, normal, unused = ob.ray_cast(origin, -direction)
                if not hit:
                    raise ValueError("The recorded old wall could not be found")
                surface = surface + direction * (skin * (.55 + relief * math.sin(math.pi*(.04+.92*t))))
                row.append(len(verts))
                verts.append(tuple(surface))
            if last is not None:
                for k in range(len(row)-1):
                    faces.append((last[k], last[k+1], row[k+1], row[k]))
            last = row
    lap = bpy.data.meshes.new("Four overlapping paper returns")
    lap.from_pydata(verts, [], faces)
    lap.materials.append(ob.material_slots[0].material)
    lap.update()
    folded = bpy.data.objects.new("Visible diagonal paper overlaps", lap)
    bpy.context.scene.collection.objects.link(folded)
    for poly in lap.polygons:
        poly.use_smooth = True
    # Folded edges share the cup colour; light and the displaced surface reveal
    # them, rather than a painted line. The confirmed flat base is untouched.
    recolor(ob, (132, 115, 87), (145, 121, 84), (.48, .15), (.33, .33))
    return folded


def refine(pilot, ob):
    if bpy.context.scene.get("m50_project") != "M50-20261209":
        raise RuntimeError("Open the project's M50 copy before running the pilot")
    if ob.type != "MESH" or ob.get("m50_candidate"):
        raise ValueError("Expected an untouched copy of the old model")
    ob["m50_candidate"] = pilot
    extra = None
    if pilot == "round":
        rolled(ob)
    elif pilot == "square":
        square(ob)
    elif pilot == "fire":
        extra = flame(ob)
    else:
        raise ValueError("Unknown M50 product")
    return [ob, extra] if extra else [ob]
