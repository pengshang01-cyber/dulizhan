"""Render the untouched and edited M50 meshes with the same lens, lights and framing.

Run with Blender --background --factory-startup --python this-file -- key glb output-directory phase.
For the review boards the real photographs stay on the factory computer.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector


# Direction, framing, aim height, camera distance and camera roll. Only the
# lens was fitted to the original photo. Old and new share exactly this camera.
VIEWS = {
    "round": (8, 39, .097, .018, .117, 4),
    "square": (2, 29, .087, .013, None, 0),
    "fire": (54.5, 32.5, .112, .034, .893, 6),
}


def point_at(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


def studio(scene, target):
    for name, pos, energy, size in [
        ("Large softbox", (-.14, -.15, .19), 1.05, .13),
        ("White fill", (.16, -.04, .105), .45, .14),
        ("Top reflection", (.025, .13, .18), .95, .10),
    ]:
        lamp = bpy.data.lights.new(name=name, type="AREA")
        lamp.energy, lamp.shape, lamp.size = energy, "DISK", size
        obj = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = pos
        point_at(obj, target)
    scene.world = bpy.data.worlds.new("M50 neutral studio")
    scene.world.use_nodes = True
    sky = next(node for node in scene.world.node_tree.nodes if node.type == "BACKGROUND")
    sky.inputs["Color"].default_value = (1, 1, 1, 1)
    sky.inputs["Strength"].default_value = .40


def render():
    key, source, folder, phase = sys.argv[sys.argv.index("--") + 1:]
    target_path = Path(folder)
    target_path.mkdir(parents=True, exist_ok=True)
    if phase not in {"before", "after"} or key not in VIEWS:
        raise ValueError("Unknown sample or phase")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
    scene = bpy.context.scene
    az, el, scale, center_height, camera_distance, roll = VIEWS[key]
    target = Vector((0, 0, center_height))
    studio(scene, target)
    camera_data = bpy.data.cameras.new("M50 camera")
    camera_data.clip_start = .001
    camera_data.clip_end = 10
    if camera_distance:
        camera_data.type = "PERSP"
        camera_data.lens = camera_data.sensor_width * camera_distance / scale
    else:
        camera_data.type = "ORTHO"
        camera_data.ortho_scale = scale
    camera = bpy.data.objects.new("M50 camera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.view_settings.view_transform = "AgX"
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    angles = [("photo", az, el)]
    if key == "square":
        angles.append(("top", 0, 83))
    if phase == "after":
        angles += [(f"turn-{n + 1}", az + 60 * n, el) for n in range(6)]
    frames = {}
    for label, yaw, elev in angles:
        out = target_path / f"{key}-{phase}-{label}.png"
        if (yaw, elev) in frames:
            out.write_bytes(frames[(yaw, elev)].read_bytes())
            continue
        a, b = math.radians(yaw), math.radians(elev)
        direction = Vector((math.sin(a)*math.cos(b), -math.cos(a)*math.cos(b), math.sin(b)))
        camera.location = target + (camera_distance or .36) * direction
        orientation = (target-camera.location).to_track_quat("-Z", "Y")
        camera.rotation_mode = "QUATERNION"
        camera.rotation_quaternion = orientation @ Quaternion((0,0,1), math.radians(roll))
        scene.render.filepath = str(out.resolve())
        bpy.ops.render.render(write_still=True)
        frames[(yaw, elev)] = out


if __name__ == "__main__":
    render()
