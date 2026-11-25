"""Bake the production GLBs into indexed PBR geometry for the mobile maps."""
import base64
import hashlib
import json
import struct
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1] / "public" / "war-v3"
DTYPES = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def encode(array):
    return base64.b64encode(array.tobytes()).decode("ascii")


TEXTURES = {hashlib.sha256(path.read_bytes()).digest(): path.name
            for path in (ROOT / "pbr-textures").glob("*.png")}


def bake(path, selected=None, paving=None, open_gate=False):
    raw = path.read_bytes()
    length = struct.unpack_from("<I", raw, 12)[0]
    spec = json.loads(raw[20:20 + length])
    data = memoryview(raw)[28 + length:]

    def view(idx):
        entry = spec["bufferViews"][idx]
        pos = entry.get("byteOffset", 0)
        return data[pos:pos + entry["byteLength"]]

    def attr(idx):
        entry = spec["accessors"][idx]
        width = WIDTH[entry["type"]]
        return np.frombuffer(view(entry["bufferView"]), DTYPES[entry["componentType"]],
                             entry["count"] * width, entry.get("byteOffset", 0)).reshape(-1, width)

    def texture(info):
        image = spec["images"][spec["textures"][info["index"]]["source"]]
        return TEXTURES[hashlib.sha256(view(image["bufferView"])).digest()]

    materials = []
    for material in spec["materials"]:
        pbr = material["pbrMetallicRoughness"]
        materials.append(dict(name=material["name"], base=texture(pbr["baseColorTexture"]),
                              normal=texture(material["normalTexture"]), orm=texture(pbr["metallicRoughnessTexture"]),
                              ao=texture(material["occlusionTexture"]),
                              strength=material["occlusionTexture"].get("strength", 1),
                              scale=material["normalTexture"].get("scale", 1),
                              metallic=pbr.get("metallicFactor", 1), rough=pbr.get("roughnessFactor", 1),
                              color=pbr.get("baseColorFactor", [1, 1, 1, 1])[:3],
                              emissive=material.get("emissiveFactor", [0, 0, 0])))
    positions, colors, indices, normals, uvs, face_materials = [], [], [], [], [], []
    count = 0
    for node in spec["nodes"]:
        if selected and node["name"] not in selected:
            continue
        assert not any(k in node for k in ("children", "scale", "rotation", "matrix")), path
        for prim in spec["meshes"][node["mesh"]]["primitives"]:
            if paving and materials[prim["material"]]["name"] != paving:
                continue
            a = prim["attributes"]
            p = attr(a["POSITION"]) + np.array(node.get("translation", [0, 0, 0]))
            c = attr(a["COLOR_0"])[:, :3].copy()
            normals.append(attr(a["NORMAL"]))
            uvs.append(attr(a["TEXCOORD_0"]))
            ix = attr(prim["indices"]).ravel() if "indices" in prim else np.arange(len(p))
            positions.append(p)
            colors.append(c)
            indices.append(ix.astype(int) + count)
            face_materials.extend([prim["material"]] * (len(ix) // 3))
            count += len(p)
    p = np.concatenate(positions)
    lo, hi = p.min(axis=0), p.max(axis=0)
    span = hi - lo
    assert min(span) > 0
    xyz = np.rint((p - lo) / span * 32767).astype("<i2")
    rgb = np.rint(np.clip(np.concatenate(colors), 0, 1) * 255).astype("u1")
    # Preserve hard surface edges by including the face normal in the vertex key.
    ix = np.concatenate(indices).reshape(-1, 3)
    face = np.cross(p[ix[:, 1]] - p[ix[:, 0]], p[ix[:, 2]] - p[ix[:, 0]])
    good = np.linalg.norm(face, axis=1) > 1e-8
    if open_gate:
        # The war-map bridge is a through road. Keep the stone arch and upper
        # lacquered columns while removing the low door leaves from this copy.
        lacquer = next(i for i, m in enumerate(materials) if m["name"] == "M_redlacquer")
        good &= (np.array(face_materials) != lacquer) | (p[ix, 1].max(axis=1) > 4.1)
    if path.stem in {"streetfront", "farmstead", "homestead"}:
        # These static map miniatures are viewed from above. Horizontal undersides
        # are back-facing throughout the map camera range.
        good &= face[:, 1] >= -0.99999 * np.linalg.norm(face, axis=1)
        # Omit whole subpixel battens and pins, keeping the original positions of
        # every surviving surface, including thin but wide roof and wall panels.
        _, welded = np.unique(xyz, axis=0, return_inverse=True)
        roots = list(range(len(p)))
        def root(v):
            while roots[v] != v:
                roots[v] = roots[roots[v]]
                v = roots[v]
            return v
        for a, b, c in welded[ix]:
            roots[root(b)] = root(a)
            roots[root(c)] = root(a)
        labels = np.array([root(v) for v in welded])
        for group in np.unique(labels):
            dims = np.sort(np.ptp(p[labels == group], axis=0))
            if dims[1] < max(span) * 0.045:
                good &= labels[ix[:, 0]] != group
    material_ids = np.array(face_materials)[good]
    order = np.argsort(material_ids, kind="stable")
    ix = ix[good][order].ravel()
    normal = np.rint(np.clip(np.concatenate(normals), -1, 1) * 127)
    uv = np.concatenate(uvs)
    verts, remap = np.unique(np.column_stack((xyz, rgb, normal, uv))[ix], axis=0, return_inverse=True)
    assert len(verts) < 65536
    groups = [[int(idx), int(n * 3)] for idx, n in zip(*np.unique(material_ids, return_counts=True))]
    return [span.round(5).tolist(), encode(verts[:, :3].astype("<i2")), encode(verts[:, 3:6].astype("u1")),
            encode(verts[:, 6:9].astype("i1")), encode(remap.astype("<u2")),
            [float((lo[0]+hi[0])/2), float(lo[1]), float((lo[2]+hi[2])/2)],
            encode(verts[:, 9:].astype("<f4")), groups, materials]


def main():
    models = {}
    common_props = ("Bridge_Railing_01", "Ferry_Pier_01", "RiverBoat_01", "Street_Lamp_01")
    economy_props = ("Street_Archway_01",)
    war_props = ("Bridge_Deck_01", "Bridge_Pier_01", "Road_Old_Straight", "Road_Main_Straight",
                 "Road_Vmain_Straight", "Road_Lane_Straight", "Road_Track_Straight", "Road_Signpost",
                 "Road_Old_Cross", "Road_Main_Cross", "Road_Main_Tee", "Road_Main_Curve", "Bridge_Ramp_01")
    for pattern in ["SM_JZG_Econ_*", "SM_JZG_Landmark_*", "SM_JZG_Build_*", "SM_JZG_Prop_Barricade",
                    "SM_JZG_CityGate_01_LOD1", "SM_JZG_CityWall_8m_LOD1"]:
        for path in sorted((ROOT / "pbr-assets").glob(pattern + ".glb")):
            models[path.stem.removeprefix("SM_JZG_")] = bake(path)
    junction = {"Road_Old_Cross": "M_slate_plaza", "Road_Main_Cross": "M_asphalt_road",
                "Road_Main_Tee": "M_asphalt_road", "Road_Main_Curve": "M_asphalt_road"}
    for model_id in common_props + economy_props + war_props:
        models[model_id] = bake(ROOT / "pbr-assets" / ("SM_JZG_" + model_id + ".glb"), paving=junction.get(model_id))
    models["CityGate_01_OpenRoad"] = bake(ROOT / "pbr-assets" / "SM_JZG_CityGate_01_LOD1.glb", open_gate=True)
    pedestrian = ROOT / "pbr-assets" / "SM_JZG_Actor_Pedestrian.glb"
    raw = pedestrian.read_bytes()
    actor_nodes = json.loads(raw[20:20 + struct.unpack_from("<I", raw, 12)[0]])["nodes"]
    actor_parts = set()
    for node in actor_nodes:
        name = "Actor_Pedestrian_" + node["name"]
        record = bake(pedestrian, [node["name"]])
        record.append(node["translation"])
        models[name] = record
        actor_parts.add(name)
    for path in sorted((ROOT / "assets").glob("*.glb")):
        if not path.stem.startswith("unit_"):
            models[path.stem] = bake(path)
    for key, body, weapon in [
        ("spear", "soldier_0", "weapon_spear_0"), ("archer", "archer_0", "weapon_bow_0"),
        ("cavalry", "cav_unit_0", "weapon_lance_0")
    ]:
        path = ROOT / "assets" / ("unit_" + key + ".glb")
        models["unit_" + key] = bake(path, [body])
        models["weapon_" + key] = bake(path, [weapon])
    models["unit_siege"] = bake(ROOT / "assets/unit_siege.glb")
    shared = {"streetfront", "farmstead", "Build_Courtyard3_01", *common_props, *actor_parts}
    historic = {"Landmark_" + name for name in ["Shanshan", "Wanshou", "Yuwang", "Henan",
                                                 "Chenghuang", "Pinglang", "Sanshengbei", "Market"]}
    for name, subset in [
        ("econ", {k: v for k, v in models.items()
                  if k.startswith("Econ_") or k in shared | historic or k in economy_props}),
        ("war", {k: v for k, v in models.items() if not k.startswith("Econ_") and k not in economy_props})
    ]:
        target = ROOT / (name + "-model-data.js")
        # Multiple landmarks share geometry streams. Emit each identical stream once,
        # preserving each model's independent material groups and original PBR data.
        streams = {}
        rows = {}
        for model_id, record in subset.items():
            row = record.copy()
            for i in (1, 2, 3, 4, 6):
                row[i] = streams.setdefault(row[i], len(streams))
            rows[model_id] = row
        compact = lambda obj: json.dumps(obj, separators=(",", ":"))
        target.write_text(
            "window.JZG_MAP_DATA=(function(streams,rows){for(const row of Object.values(rows))"
            "for(const i of [1,2,3,4,6])row[i]=streams[row[i]];return rows;})("
            + compact(list(streams)) + "," + compact(rows) + ");\n", encoding="ascii")
        print(f"{name}: {len(subset)} models, {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
