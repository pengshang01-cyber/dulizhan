"""Turn the factory's triangular coated-cup dimensions into a closed paper mesh."""

from math import atan2, cos, pi, sin


def triangle_mesh(variant, mesh_type):
    """Build the three flat sides and rounded corner fans in millimetres."""
    dimensions = variant["modelMm"]
    mesh = mesh_type()
    mesh.smooth = set()
    # Order around the cup: right end of the long edge, opposite tip, left end.
    counts = (6, 5, 6)
    centers = ((0.82, -0.68), (0, 0.76), (-0.82, -0.68))
    corner_factors = (1.12, 0.72, 1.12)
    paper = 0.13  # Display thickness only. The factory has not measured it.
    levels = (0, 0.06, 0.22, 0.50, 0.76, 1)

    def edge_normal(i, j):
        x1, y1 = centers[i]
        x2, y2 = centers[j]
        return atan2(y2 - y1, x2 - x1) - pi / 2

    def ring(fraction, inner):
        # Observed proportions from 03-05/03-06. The traced outline of 03-07
        # is compared with the projected result, never used as mesh vertices.
        base_radius = 0.14 + 0.65 * fraction
        pinch = 0.16 * (0.07 + 0.93 * fraction)
        level = dimensions["height"] * fraction
        points = []
        for i, (cx, cy) in enumerate(centers):
            following = (i + 1) % 3
            start = edge_normal((i - 1) % 3, i)
            stop = edge_normal(i, following)
            while stop <= start:
                stop += 2 * pi
            radius = base_radius * corner_factors[i]
            peaks = counts[i]
            for step in range(peaks * 10 + 1):
                phase = step / (peaks * 10)
                angle = start + (stop - start) * phase
                valley = (1 + cos(2 * pi * peaks * phase)) / 2
                arc_radius = radius * (1 - pinch * valley)
                points.append((
                    cx + arc_radius * cos(angle),
                    cy + arc_radius * sin(angle),
                    level - 1.65 * valley * fraction**2,
                ))
            nx, ny = centers[following]
            next_radius = base_radius * corner_factors[following]
            for knot in range(1, 10):
                t = knot / 10
                edge_radius = (1 - pinch) * ((1 - t) * radius + t * next_radius)
                points.append((
                    (1 - t) * cx + t * nx + edge_radius * cos(stop),
                    (1 - t) * cy + t * ny + edge_radius * sin(stop),
                    level - (1.65 + 0.35 * sin(pi * t)) * fraction**2,
                ))
        xs, ys, _ = zip(*points)
        x0, y0 = min(xs), min(ys)
        width, depth = max(xs) - x0, max(ys) - y0
        length_mm, width_mm = (
            dimensions["base" + axis] * (1 - fraction)
            + dimensions["top" + axis] * fraction - 2 * paper * inner
            for axis in ("X", "Y")
        )
        return [
            mesh.vertex(
                ((x - x0) / width - 0.5) * length_mm,
                ((y - y0) / depth - 0.5) * width_mm,
                z + paper * inner * (1 - fraction),
            )
            for x, y, z in points
        ]

    previous = None
    for inner, heights in ((False, levels), (True, reversed(levels))):
        for fraction in heights:
            current = ring(fraction, inner)
            if previous is None:
                mesh.cap(current, 0, reverse=True)
            else:
                first_face = len(mesh.faces)
                mesh.bridge(previous, current, int(inner))
                mesh.smooth.update(range(first_face, len(mesh.faces)))
            previous = current
    mesh.cap(previous, 1)
    return mesh
