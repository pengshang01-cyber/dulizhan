"""Explain why the two 30-mm-base round cup candidates remain unassigned.

Run with Python and NumPy. Points below were read on the 975 x 1300 thumbnail
of the original 02-11. This is a camera estimate, not a factory measurement.
The lower rim of the base is only partly visible: tracing it differently
changes the estimated diameter. A similarly coloured cup in another picture
cannot resolve that ambiguity.
"""

import numpy as np


# Centres of the ticks for 10, 20, ... 90 mm, on two rows of the same steel
# ruler. Sample lines were chosen where the long tick marks are clearly visible.
FAR = [(393, 683), (458, 686), (522, 689), (587, 692), (653, 695),
       (718, 698), (784, 701), (849, 704), (914, 707)]
NEAR_X = [377, 448, 519, 590, 662, 734, 805, 877, 948]
NEAR = [(x, 789 + 0.05 * (x - 305) - 12) for x in NEAR_X]
# Approximate cup-foot and opening edges, marked independently of either model.
BASE = [(375,568),(400,589),(420,604),(450,612),(470,614),(495,612),(520,604),(543,590),(556,575)]
RIM = [(322,414),(350,375),(411,345),(467,339),(524,345),(570,363),(603,396),
       (614,428),(597,453),(555,486),(493,503),(432,499),(377,476),(339,447)]
# Equivalent 24-mm lens from EXIF, assuming centred principal point and no
# distortion. The close-range smartphone lens is not a calibrated survey camera.
FOCAL = 24 * np.hypot(975, 1300) / np.hypot(36, 24)
K = np.array([[FOCAL, 0, 487.5], [0, FOCAL, 650], [0, 0, 1]])


def ground_plane():
    equations = []
    for y, pixels in ((0, NEAR), (1, FAR)):
        for x, (u, v) in enumerate(pixels, start=1):
            x *= 10
            u, v, _ = np.linalg.solve(K, [u, v, 1])
            equations.extend(((x, y, 1, 0, 0, 0, -u*x, -u*y, -u),
                              (0, 0, 0, x, y, 1, -v*x, -v*y, -v)))
    _, _, vt = np.linalg.svd(equations)
    homography = vt[-1].reshape(3, 3)
    homography *= np.sign(homography[2, 2]) / np.linalg.norm(homography[:, 0])
    homography[:, 1] /= np.linalg.norm(homography[:, 1])
    normal = np.cross(homography[:, 0], homography[:, 1])
    normal *= -np.sign(normal @ homography[:, 2]) / np.linalg.norm(normal)
    return homography, normal


def circle_centre(pixels, height, plane, normal):
    projection = plane.copy()
    projection[:, 2] += normal * height
    rays = np.column_stack([pixels, np.ones(len(pixels))])
    ground = np.linalg.solve(K @ projection, rays.T).T
    xy = ground[:, :2] / ground[:, 2, None]
    coefficients = np.column_stack((2 * xy, np.ones(len(xy))))
    circle, *_ = np.linalg.lstsq(coefficients, np.sum(xy**2, axis=1), rcond=None)
    return circle[:2]


def main():
    plane, normal = ground_plane()
    centre = circle_centre(BASE, 0, plane, normal)
    result = min((np.linalg.norm(circle_centre(RIM, h, plane, normal) - centre), h)
                 for h in np.arange(10, 40, 0.25))
    # The 02-09 side photo only yields a height if its base is known to be 30 mm.
    side_ratio = (103 / 156 * 30, 106 / 156 * 30)
    print(f"02-09: height from a 30-mm base assumption: {side_ratio[0]:.1f}–{side_ratio[1]:.1f} mm")
    print(f"02-11: height from ruler, partial foot and opening curves: {result[1]:.2f} mm")
    print("The poses and sample identities are uncertain. Keep rows 95 and 96 unchanged.")


if __name__ == "__main__":
    main()
