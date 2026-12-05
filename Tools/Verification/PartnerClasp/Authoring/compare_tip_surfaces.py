"""在同一帧交换指尖和对手表面的选区，单位为毫米。"""
from pathlib import Path

import igl
import numpy as np


def index_gap(sample, actor, partner, source_region, target_region):
    source = actor + "_" + source_region
    target = partner + "_" + target_region
    tips = sample[source + "_vertices"][sample[source + "_index"]]
    vertices = sample[target + "_vertices"]
    faces = sample[target + "_faces"]
    squared, _, _ = igl.point_mesh_squared_distance(
        tips.astype(np.float64), vertices.astype(np.float64), faces.astype(np.int64)
    )
    return float(np.sqrt(squared.min()) * 1000)


def main():
    file = Path(__file__).with_name("第36帧右手选区.npz")
    with np.load(file) as sample:
        for source in ("visible", "direct"):
            for target in ("visible", "direct"):
                einar = index_gap(sample, "einar", "sintel", source, target)
                sintel = index_gap(sample, "sintel", "einar", source, target)
                print(f"{source:7} → {target:7}   Einar {einar:6.3f} mm   Sintel {sintel:6.3f} mm")


if __name__ == "__main__":
    main()
