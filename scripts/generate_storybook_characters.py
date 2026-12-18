#!/usr/bin/env python3
"""
Generate soft, organic, UV-mapped, watercolor-textured storybook 3D characters
for Purr Island (Lili Island):
  - client/public/models/tabby_cat.glb  (Xiao Li — plush storybook tabby kitten)
  - client/public/models/kid_avatar.glb (Storybook 1st-grade child)

Preserves all exact rig/accessory node names and coordinate bounds used by:
  PurrIslandScene.tsx, CozyRoomScene.tsx, and MathFishingScene.tsx.
"""

from __future__ import annotations

import io
import json
import math
import os
import struct
from dataclasses import dataclass, field
from typing import Callable, Optional

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS_DIR = os.path.join(ROOT, "client", "public", "models")


# ---------------------------------------------------------------------------
# Minimal, strict glTF 2.0 (.glb) binary writer with embedded PNG textures
# ---------------------------------------------------------------------------


@dataclass
class MeshData:
    positions: np.ndarray  # (N, 3) float32
    normals: np.ndarray  # (N, 3) float32
    uvs: np.ndarray  # (N, 2) float32
    indices: np.ndarray  # (M,) uint32
    material_name: str


@dataclass
class MaterialSpec:
    name: str
    base_color: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0)
    metallic: float = 0.0
    roughness: float = 0.92
    image: Optional[Image.Image] = None
    alpha_mode: str = "OPAQUE"
    double_sided: bool = False
    emissive: Optional[tuple[float, float, float]] = None


@dataclass
class NodeSpec:
    name: str
    mesh: Optional[MeshData] = None
    children: list["NodeSpec"] = field(default_factory=list)


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb_srgb(r: int, g: int, b: int, a: float = 1.0) -> tuple[float, float, float, float]:
    return (srgb_to_linear(r / 255.0), srgb_to_linear(g / 255.0), srgb_to_linear(b / 255.0), a)


def write_glb(path: str, root_nodes: list[NodeSpec], materials: list[MaterialSpec]) -> None:
    bin_chunks: list[bytes] = []
    bin_offset = 0
    buffer_views: list[dict] = []
    accessors: list[dict] = []
    images: list[dict] = []
    textures: list[dict] = []
    samplers: list[dict] = [
        {
            "magFilter": 9729,  # LINEAR
            "minFilter": 9987,  # LINEAR_MIPMAP_LINEAR
            "wrapS": 33071,  # CLAMP_TO_EDGE
            "wrapT": 33071,  # CLAMP_TO_EDGE
        }
    ]
    gltf_materials: list[dict] = []
    mat_index_map: dict[str, int] = {}

    def append_bytes(data: bytes, target: Optional[int] = None) -> int:
        nonlocal bin_offset
        pad = (4 - (len(data) % 4)) % 4
        padded = data + (b"\x00" * pad)
        bv: dict = {
            "buffer": 0,
            "byteOffset": bin_offset,
            "byteLength": len(data),
        }
        if target is not None:
            bv["target"] = target
        bv_idx = len(buffer_views)
        buffer_views.append(bv)
        bin_chunks.append(padded)
        bin_offset += len(padded)
        return bv_idx

    for mat in materials:
        mat_idx = len(gltf_materials)
        mat_index_map[mat.name] = mat_idx
        pbr: dict = {
            "baseColorFactor": [float(x) for x in mat.base_color],
            "metallicFactor": float(mat.metallic),
            "roughnessFactor": float(mat.roughness),
        }
        if mat.image is not None:
            buf = io.BytesIO()
            if mat.image.mode == "RGBA":
                mat.image.save(buf, format="PNG", optimize=True)
                mime = "image/png"
            else:
                mat.image.convert("RGB").save(buf, format="JPEG", quality=92, optimize=True)
                mime = "image/jpeg"
            img_bytes = buf.getvalue()
            bv_idx = append_bytes(img_bytes)
            img_idx = len(images)
            images.append({"bufferView": bv_idx, "mimeType": mime})
            tex_idx = len(textures)
            textures.append({"sampler": 0, "source": img_idx})
            pbr["baseColorTexture"] = {"index": tex_idx}
        mat_dict: dict = {
            "name": mat.name,
            "pbrMetallicRoughness": pbr,
            "doubleSided": mat.double_sided,
        }
        if mat.alpha_mode != "OPAQUE":
            mat_dict["alphaMode"] = mat.alpha_mode
        if mat.emissive is not None:
            mat_dict["emissiveFactor"] = [float(x) for x in mat.emissive]
        gltf_materials.append(mat_dict)

    gltf_meshes: list[dict] = []
    gltf_nodes: list[dict] = []

    def add_mesh(md: MeshData) -> int:
        pos = np.ascontiguousarray(md.positions, dtype=np.float32)
        nrm = np.ascontiguousarray(md.normals, dtype=np.float32)
        uv = np.ascontiguousarray(md.uvs, dtype=np.float32)
        idx = np.ascontiguousarray(md.indices, dtype=np.uint32)

        pos_bv = append_bytes(pos.tobytes(), target=34962)
        nrm_bv = append_bytes(nrm.tobytes(), target=34962)
        uv_bv = append_bytes(uv.tobytes(), target=34962)

        if int(pos.shape[0]) <= 65535:
            idx16 = np.ascontiguousarray(idx, dtype=np.uint16)
            idx_bv = append_bytes(idx16.tobytes(), target=34963)
            idx_comp = 5123  # UNSIGNED_SHORT
        else:
            idx_bv = append_bytes(idx.tobytes(), target=34963)
            idx_comp = 5125  # UNSIGNED_INT

        pos_acc = len(accessors)
        accessors.append(
            {
                "bufferView": pos_bv,
                "componentType": 5126,
                "count": int(pos.shape[0]),
                "type": "VEC3",
                "min": [float(x) for x in pos.min(axis=0)],
                "max": [float(x) for x in pos.max(axis=0)],
            }
        )
        nrm_acc = len(accessors)
        accessors.append(
            {
                "bufferView": nrm_bv,
                "componentType": 5126,
                "count": int(nrm.shape[0]),
                "type": "VEC3",
            }
        )
        uv_acc = len(accessors)
        accessors.append(
            {
                "bufferView": uv_bv,
                "componentType": 5126,
                "count": int(uv.shape[0]),
                "type": "VEC2",
            }
        )
        idx_acc = len(accessors)
        accessors.append(
            {
                "bufferView": idx_bv,
                "componentType": idx_comp,
                "count": int(idx.shape[0]),
                "type": "SCALAR",
            }
        )

        mesh_idx = len(gltf_meshes)
        gltf_meshes.append(
            {
                "primitives": [
                    {
                        "attributes": {
                            "POSITION": pos_acc,
                            "NORMAL": nrm_acc,
                            "TEXCOORD_0": uv_acc,
                        },
                        "indices": idx_acc,
                        "material": mat_index_map[md.material_name],
                    }
                ]
            }
        )
        return mesh_idx

    def add_node(ns: NodeSpec) -> int:
        node_idx = len(gltf_nodes)
        entry: dict = {"name": ns.name}
        gltf_nodes.append(entry)
        if ns.mesh is not None:
            entry["mesh"] = add_mesh(ns.mesh)
        if ns.children:
            entry["children"] = [add_node(ch) for ch in ns.children]
        return node_idx

    scene_root_indices = [add_node(rn) for rn in root_nodes]

    gltf_json: dict = {
        "asset": {"version": "2.0", "generator": "purr-island-storybook-sculptor"},
        "scene": 0,
        "scenes": [{"nodes": scene_root_indices}],
        "nodes": gltf_nodes,
        "meshes": gltf_meshes,
        "materials": gltf_materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": bin_offset}],
    }
    if images:
        gltf_json["images"] = images
        gltf_json["textures"] = textures
        gltf_json["samplers"] = samplers

    json_bytes = json.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * json_pad

    bin_bytes = b"".join(bin_chunks)
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)

    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
        f.write(bin_bytes)


# ---------------------------------------------------------------------------
# Smooth Organic Geometry Builders (NumPy)
# ---------------------------------------------------------------------------


def compute_smooth_normals(
    positions: np.ndarray,
    indices: np.ndarray,
    blend_center: Optional[tuple[float, float, float]] = None,
    blend_radii: tuple[float, float, float] = (1.0, 1.0, 1.0),
    blend_weight: float = 0.0,
) -> np.ndarray:
    tris = indices.reshape(-1, 3)
    v0 = positions[tris[:, 0]]
    v1 = positions[tris[:, 1]]
    v2 = positions[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)  # area-weighted face normals

    normals = np.zeros_like(positions, dtype=np.float64)
    np.add.at(normals, tris[:, 0], fn)
    np.add.at(normals, tris[:, 1], fn)
    np.add.at(normals, tris[:, 2], fn)

    # Weld normals across coincident seam vertices so UV seams have zero hard lighting edge!
    quant = np.round(positions * 20000.0).astype(np.int64)
    _, inv = np.unique(quant, axis=0, return_inverse=True)
    welded = np.zeros((inv.max() + 1, 3), dtype=np.float64)
    np.add.at(welded, inv, normals)
    normals = welded[inv]

    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = normals / np.maximum(lengths, 1e-8)

    if blend_center is not None and blend_weight > 0.0:
        c = np.array(blend_center, dtype=np.float64)
        inv_r = 1.0 / np.maximum(np.array(blend_radii, dtype=np.float64), 1e-4)
        radial = (positions.astype(np.float64) - c) * inv_r
        radial = radial / np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-8)
        normals = normals * (1.0 - blend_weight) + radial * blend_weight
        normals = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-8)

    return normals.astype(np.float32)


def ensure_outward_winding(positions: np.ndarray, indices: np.ndarray) -> np.ndarray:
    """Guarantees closed-surface triangles wind CCW outward (positive signed volume)."""
    tris = indices.reshape(-1, 3)
    v0 = positions[tris[:, 0]]
    v1 = positions[tris[:, 1]]
    v2 = positions[tris[:, 2]]
    vol6 = np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2)))
    if vol6 < 0:
        tris = tris[:, [0, 2, 1]]
        return tris.reshape(-1).astype(np.uint32)
    return indices.astype(np.uint32)


def make_grid_surface(
    pos_grid: np.ndarray,  # (V, U, 3)
    uv_grid: np.ndarray,  # (V, U, 2)
    material_name: str,
    closed_check: bool = True,
    blend_center: Optional[tuple[float, float, float]] = None,
    blend_radii: tuple[float, float, float] = (1.0, 1.0, 1.0),
    blend_weight: float = 0.0,
) -> MeshData:
    v_cnt, u_cnt, _ = pos_grid.shape
    positions = pos_grid.reshape(-1, 3).astype(np.float32)
    uvs = uv_grid.reshape(-1, 2).astype(np.float32)

    vv, uu = np.meshgrid(np.arange(v_cnt - 1), np.arange(u_cnt - 1), indexing="ij")
    i00 = (vv * u_cnt + uu).reshape(-1)
    i10 = (vv * u_cnt + (uu + 1)).reshape(-1)
    i01 = ((vv + 1) * u_cnt + uu).reshape(-1)
    i11 = ((vv + 1) * u_cnt + (uu + 1)).reshape(-1)

    # Filter degenerate pole triangles cleanly while preserving grid topology
    t1 = np.stack([i00, i01, i10], axis=1)
    t2 = np.stack([i10, i01, i11], axis=1)
    tris = np.concatenate([t1, t2], axis=0)

    e1 = positions[tris[:, 1]] - positions[tris[:, 0]]
    e2 = positions[tris[:, 2]] - positions[tris[:, 0]]
    area = np.linalg.norm(np.cross(e1, e2), axis=1)
    tris = tris[area > 1e-10]
    indices = tris.reshape(-1).astype(np.uint32)

    if closed_check:
        indices = ensure_outward_winding(positions, indices)

    normals = compute_smooth_normals(
        positions,
        indices,
        blend_center=blend_center,
        blend_radii=blend_radii,
        blend_weight=blend_weight,
    )
    return MeshData(positions, normals, uvs, indices, material_name)


def make_sculpted_sphere(
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    material_name: str,
    u_segs: int = 64,
    v_segs: int = 44,
    deform: Optional[Callable[[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray], tuple[np.ndarray, np.ndarray, np.ndarray]]] = None,
    normal_blend: float = 0.0,
) -> MeshData:
    """
    UV sphere with u=0.5 aligned to FRONT (+Z), u=0/1 at BACK (-Z), v=0 at TOP (+Y), v=1 at BOTTOM (-Y).
    Right-handed: u increasing from 0 -> 0.5 -> 1 sweeps -Z -> -X (viewer left) -> +Z -> +X (viewer right) -> -Z.
    """
    u = np.linspace(0.0, 1.0, u_segs + 1)
    v = np.linspace(0.0, 1.0, v_segs + 1)
    uu, vv = np.meshgrid(u, v)

    # phi=0 at +Y (top), phi=pi at -Y (bottom)
    phi = vv * np.pi
    # theta=0 at +Z when u=0.5; u=0.25 -> -X; u=0.75 -> +X; u=0/1 -> -Z
    theta = (uu - 0.5) * 2.0 * np.pi

    sin_phi = np.sin(phi)
    nx = sin_phi * np.sin(theta)
    ny = np.cos(phi)
    nz = sin_phi * np.cos(theta)

    x = nx * radii[0]
    y = ny * radii[1]
    z = nz * radii[2]

    if deform is not None:
        x, y, z = deform(x, y, z, theta, phi)

    pos = np.stack([x + center[0], y + center[1], z + center[2]], axis=-1)
    uv = np.stack([uu, vv], axis=-1)

    return make_grid_surface(
        pos,
        uv,
        material_name,
        closed_check=True,
        blend_center=center if normal_blend > 0 else None,
        blend_radii=radii,
        blend_weight=normal_blend,
    )


def make_superellipsoid(
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    material_name: str,
    e1: float = 0.45,
    e2: float = 0.45,
    u_segs: int = 44,
    v_segs: int = 30,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> MeshData:
    """Smooth pillowy rounded-box / cushion shape (great for backpacks, pillows, shoes)."""
    u = np.linspace(0.0, 1.0, u_segs + 1)
    v = np.linspace(0.0, 1.0, v_segs + 1)
    uu, vv = np.meshgrid(u, v)

    phi = (0.5 - vv) * np.pi  # +pi/2 top -> -pi/2 bottom
    theta = (uu - 0.5) * 2.0 * np.pi

    def spow(val: np.ndarray, p: float) -> np.ndarray:
        return np.sign(val) * (np.abs(val) ** p)

    cphi = spow(np.cos(phi), e1)
    x = radii[0] * cphi * spow(np.sin(theta), e2)
    y = radii[1] * spow(np.sin(phi), e1)
    z = radii[2] * cphi * spow(np.cos(theta), e2)

    pts = np.stack([x, y, z], axis=-1)
    pts = rotate_points(pts, rot_xyz)
    pts[..., 0] += center[0]
    pts[..., 1] += center[1]
    pts[..., 2] += center[2]

    uv = np.stack([uu, vv], axis=-1)
    return make_grid_surface(pts, uv, material_name, closed_check=True)


def rotate_points(pts: np.ndarray, rot_deg: tuple[float, float, float]) -> np.ndarray:
    rx, ry, rz = [math.radians(a) for a in rot_deg]
    out = pts.copy()
    if abs(rx) > 1e-6:
        c, s = math.cos(rx), math.sin(rx)
        y, z = out[..., 1].copy(), out[..., 2].copy()
        out[..., 1] = c * y - s * z
        out[..., 2] = s * y + c * z
    if abs(ry) > 1e-6:
        c, s = math.cos(ry), math.sin(ry)
        x, z = out[..., 0].copy(), out[..., 2].copy()
        out[..., 0] = c * x + s * z
        out[..., 2] = -s * x + c * z
    if abs(rz) > 1e-6:
        c, s = math.cos(rz), math.sin(rz)
        x, y = out[..., 0].copy(), out[..., 1].copy()
        out[..., 0] = c * x - s * y
        out[..., 1] = s * x + c * y
    return out


def make_vertical_loft(
    rings: list[tuple[float, float, float, float, float, Optional[Callable[[np.ndarray], np.ndarray]]]],
    material_name: str,
    u_segs: int = 36,
    cap_top: bool = True,
    cap_bottom: bool = True,
) -> MeshData:
    """
    Smooth vertical organic loft. Each ring is (cx, y, cz, rx, rz, optional_radius_mod(theta)).
    Adds rounded pole caps cleanly so limbs/torsos/sleeves are 100% closed & soft.
    u=0.5 faces +Z; v=0 is top ring -> v=1 is bottom ring.
    """
    u = np.linspace(0.0, 1.0, u_segs + 1)
    theta = (u - 0.5) * 2.0 * np.pi
    sin_t = np.sin(theta)
    cos_t = np.cos(theta)

    full_rings = list(rings)
    if cap_top:
        cx, y, cz, rx, rz, fn = full_rings[0]
        full_rings.insert(0, (cx, y + min(rx, rz) * 0.25, cz, 1e-4, 1e-4, None))
    if cap_bottom:
        cx, y, cz, rx, rz, fn = full_rings[-1]
        full_rings.append((cx, y, cz, 1e-4, 1e-4, None))

    v_cnt = len(full_rings)
    pos = np.zeros((v_cnt, u_segs + 1, 3), dtype=np.float64)
    uv = np.zeros((v_cnt, u_segs + 1, 2), dtype=np.float64)

    ys = np.array([r[1] for r in full_rings], dtype=np.float64)
    y_max, y_min = float(ys.max()), float(ys.min())
    y_span = max(y_max - y_min, 1e-5)

    for vi, (cx, y, cz, rx, rz, fn) in enumerate(full_rings):
        mod = fn(theta) if fn is not None else np.ones_like(theta)
        pos[vi, :, 0] = cx + sin_t * rx * mod
        pos[vi, :, 1] = y
        pos[vi, :, 2] = cz + cos_t * rz * mod
        uv[vi, :, 0] = u
        uv[vi, :, 1] = (y_max - y) / y_span

    return make_grid_surface(pos, uv, material_name, closed_check=True)


def make_curve_tube(
    points: np.ndarray,  # (K, 3) centerline
    radii: np.ndarray,  # (K,) or (K, 2)
    material_name: str,
    u_segs: int = 24,
    cap_ends: bool = True,
) -> MeshData:
    """Parallel-transport smooth organic loft along a 3D curve (for tails, whiskers, scarf, ahoge)."""
    pts = np.asarray(points, dtype=np.float64)
    rad = np.asarray(radii, dtype=np.float64)
    if rad.ndim == 1:
        rad = np.stack([rad, rad], axis=-1)

    # Optionally add hemispherical soft caps at both ends
    if cap_ends:
        t0 = pts[1] - pts[0]
        t0 = t0 / max(np.linalg.norm(t0), 1e-8)
        t1 = pts[-1] - pts[-2]
        t1 = t1 / max(np.linalg.norm(t1), 1e-8)
        r0 = float(rad[0].mean())
        r1 = float(rad[-1].mean())
        pts = np.vstack([
            pts[0] - t0 * (r0 * 0.85),
            pts[0] - t0 * (r0 * 0.45),
            pts,
            pts[-1] + t1 * (r1 * 0.45),
            pts[-1] + t1 * (r1 * 0.85),
        ])
        rad = np.vstack([
            [[1e-4, 1e-4]],
            rad[0:1] * 0.72,
            rad,
            rad[-1:] * 0.72,
            [[1e-4, 1e-4]],
        ])

    k = len(pts)
    tangents = np.zeros_like(pts)
    tangents[0] = pts[1] - pts[0]
    tangents[-1] = pts[-1] - pts[-2]
    tangents[1:-1] = pts[2:] - pts[:-2]
    tangents = tangents / np.maximum(np.linalg.norm(tangents, axis=1, keepdims=True), 1e-8)

    # Parallel transport frame
    normals = np.zeros_like(pts)
    ref = np.array([1.0, 0.0, 0.0]) if abs(tangents[0, 0]) < 0.8 else np.array([0.0, 1.0, 0.0])
    n0 = np.cross(tangents[0], ref)
    normals[0] = n0 / max(np.linalg.norm(n0), 1e-8)
    for i in range(1, k):
        axis = np.cross(tangents[i - 1], tangents[i])
        sin_a = np.linalg.norm(axis)
        if sin_a < 1e-6:
            normals[i] = normals[i - 1]
        else:
            axis = axis / sin_a
            cos_a = float(np.clip(np.dot(tangents[i - 1], tangents[i]), -1.0, 1.0))
            angle = math.atan2(sin_a, cos_a)
            # Rodrigues rotation
            n_prev = normals[i - 1]
            normals[i] = (
                n_prev * math.cos(angle)
                + np.cross(axis, n_prev) * math.sin(angle)
                + axis * np.dot(axis, n_prev) * (1.0 - math.cos(angle))
            )
            normals[i] /= max(np.linalg.norm(normals[i]), 1e-8)

    binormals = np.cross(tangents, normals)

    u = np.linspace(0.0, 1.0, u_segs + 1)
    ang = u * 2.0 * np.pi
    ca, sa = np.cos(ang), np.sin(ang)

    seg_lens = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    arc = np.concatenate([[0.0], np.cumsum(seg_lens)])
    v_param = arc / max(arc[-1], 1e-6)

    pos = np.zeros((k, u_segs + 1, 3), dtype=np.float64)
    uv = np.zeros((k, u_segs + 1, 2), dtype=np.float64)
    for i in range(k):
        pos[i] = pts[i] + np.outer(ca * rad[i, 0], normals[i]) + np.outer(sa * rad[i, 1], binormals[i])
        uv[i, :, 0] = u
        uv[i, :, 1] = v_param[i]

    return make_grid_surface(pos, uv, material_name, closed_check=True)


def make_torus(
    center: tuple[float, float, float],
    major_r: float,
    minor_r: float,
    material_name: str,
    u_segs: int = 36,
    v_segs: int = 18,
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale_xyz: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> MeshData:
    u = np.linspace(0.0, 1.0, u_segs + 1)
    v = np.linspace(0.0, 1.0, v_segs + 1)
    uu, vv = np.meshgrid(u, v)
    theta = uu * 2.0 * np.pi
    phi = vv * 2.0 * np.pi

    r = major_r + minor_r * np.cos(phi)
    x = r * np.cos(theta) * scale_xyz[0]
    y = minor_r * np.sin(phi) * scale_xyz[1]
    z = r * np.sin(theta) * scale_xyz[2]
    pts = rotate_points(np.stack([x, y, z], axis=-1), rot_deg)
    pts[..., 0] += center[0]
    pts[..., 1] += center[1]
    pts[..., 2] += center[2]
    uv = np.stack([uu, vv], axis=-1)
    return make_grid_surface(pts, uv, material_name, closed_check=True)


def eval_bezier(ctrl: list[tuple[float, float, float]], n: int = 28) -> np.ndarray:
    p = np.asarray(ctrl, dtype=np.float64)
    t = np.linspace(0.0, 1.0, n)[:, None]
    deg = len(p) - 1
    out = np.zeros((n, 3), dtype=np.float64)
    for i in range(deg + 1):
        coeff = math.comb(deg, i) * ((1.0 - t) ** (deg - i)) * (t**i)
        out += coeff * p[i]
    return out


# ---------------------------------------------------------------------------
# Hand-Painted Watercolor / Plush Texture Generators (PIL + NumPy + OpenCV)
# ---------------------------------------------------------------------------


def make_soft_noise(h: int, w: int, seed: int, octaves: list[tuple[int, float]]) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    total_w = 0.0
    for grid, weight in octaves:
        small = rng.uniform(-1.0, 1.0, (grid, grid)).astype(np.float32)
        up = cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)
        acc += up * weight
        total_w += weight
    return acc / max(total_w, 1e-6)


def make_plush_watercolor_base(
    w: int,
    h: int,
    base_rgb: tuple[int, int, int],
    warm_rgb: tuple[int, int, int],
    cool_rgb: tuple[int, int, int],
    seed: int,
    fur_strength: float = 1.0,
) -> np.ndarray:
    """Returns float32 RGB image in [0, 255] with soft watercolor wash + fine plush fur micro-grain."""
    n1 = make_soft_noise(h, w, seed, [(6, 0.55), (14, 0.3), (32, 0.15)])
    n2 = make_soft_noise(h, w, seed + 17, [(8, 0.6), (22, 0.4)])
    img = np.zeros((h, w, 3), dtype=np.float32)
    base = np.array(base_rgb, dtype=np.float32)
    warm = np.array(warm_rgb, dtype=np.float32)
    cool = np.array(cool_rgb, dtype=np.float32)
    for c in range(3):
        img[..., c] = base[c] + n1 * (warm[c] - base[c]) * 0.55 + n2 * (cool[c] - base[c]) * 0.35

    if fur_strength > 0.0:
        rng = np.random.default_rng(seed + 99)
        fine = rng.normal(0.0, 1.0, (h, w)).astype(np.float32)
        # Directional plush fur blur (vertical soft wisps)
        k_v = cv2.getGaussianKernel(9, 2.2)
        k_h = cv2.getGaussianKernel(3, 0.8)
        fur = cv2.sepFilter2D(fine, -1, k_h, k_v)
        fur = fur / (np.std(fur) + 1e-5)
        img += fur[..., None] * (5.2 * fur_strength)

    return np.clip(img, 0, 255)


def paint_soft_mask_blend(
    img: np.ndarray,
    mask: np.ndarray,
    target_rgb: tuple[int, int, int],
    blur_sigma: float = 14.0,
    wisp_seed: Optional[int] = None,
    wisp_amp: float = 0.0,
    opacity: float = 1.0,
) -> np.ndarray:
    m = mask.astype(np.float32)
    if blur_sigma > 0:
        m = cv2.GaussianBlur(m, (0, 0), sigmaX=blur_sigma, sigmaY=blur_sigma)
    if wisp_seed is not None and wisp_amp > 0:
        h, w = m.shape
        n = make_soft_noise(h, w, wisp_seed, [(24, 0.5), (64, 0.35), (128, 0.15)])
        edge = 4.0 * m * (1.0 - m)
        m = np.clip(m + n * edge * wisp_amp, 0.0, 1.0)
    m = np.clip(m * opacity, 0.0, 1.0)[..., None]
    col = np.array(target_rgb, dtype=np.float32)[None, None, :]
    return img * (1.0 - m) + col * m


def make_cat_head_texture() -> Image.Image:
    """
    1024x1024 plush watercolor kitten head texture.
    u=0.5 is front (+Z), v=0 top (+Y), v=1 bottom (-Y).
    Features:
      - Warm honey-taupe plush tabby coat (inspired by cat_concept_hero.jpg & user's real cat)
      - NO forehead M marking
      - Soft feathery inverted-V creamy-white face blaze flowing into muzzle & chin
      - Soft watercolor cheek tabby stripes + tender peach cheek blush
      - Gentle hand-painted 'ω' smile under the nose
    """
    w, h = 1024, 1024
    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(162, 148, 134),   # warm soft honey-taupe (much softer than muddy grey)
        warm_rgb=(188, 172, 152),   # sunlit cream-taupe warmth
        cool_rgb=(136, 123, 112),   # gentle soft ash-brown shade
        seed=101,
        fur_strength=1.15,
    )

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # Soft darker warm crown & nape shading (subtle organic tabby feel, ZERO M!)
    crown_mask = np.exp(-((v - 0.18) / 0.22) ** 2) * np.exp(-(((u - 0.5) * 1.15) ** 2))
    img = paint_soft_mask_blend(img, crown_mask, (112, 98, 86), blur_sigma=20, opacity=0.44)

    # Back-of-head & side-crown soft tabby stripes (NO forehead M; gentle natural tabby flow)
    back_dist = np.minimum(u, 1.0 - u)
    stripe_wave = 0.5 + 0.5 * np.sin((v - 0.15) * math.pi * 7.5)
    back_stripes = np.clip(1.0 - back_dist / 0.28, 0.0, 1.0) * (stripe_wave ** 2.4) * np.clip((v - 0.12) / 0.14, 0.0, 1.0)
    img = paint_soft_mask_blend(img, back_stripes, (80, 68, 59), blur_sigma=9.5, wisp_seed=105, wisp_amp=0.40, opacity=0.68)

    # Soft feathered cheek tabby stripes curving gently outward from outer eye area
    cheek_mask = np.zeros((h, w), dtype=np.float32)
    for side in (-1.0, 1.0):
        # Upper & lower cheek tabby brush-strokes
        for k, (v0, dv, width, length) in enumerate([(0.498, -0.024, 0.015, 0.16), (0.562, 0.016, 0.014, 0.15)]):
            du = (u - 0.5) * side
            t = np.clip((du - 0.102) / length, 0.0, 1.0)
            in_range = (du >= 0.092) & (du <= 0.102 + length + 0.02)
            v_center = v0 + dv * (t ** 1.2) + 0.014 * np.sin(t * math.pi)
            taper = np.sin(np.clip((du - 0.092) / (length + 0.02), 0.0, 1.0) * math.pi)
            band = np.exp(-((v - v_center) / (width * (0.45 + 0.55 * taper))) ** 2) * taper
            cheek_mask = np.maximum(cheek_mask, np.where(in_range, band, 0.0))

    img = paint_soft_mask_blend(img, cheek_mask, (78, 65, 56), blur_sigma=7.0, wisp_seed=108, wisp_amp=0.42, opacity=0.80)

    # Inverted-V creamy-white face blaze (narrow soft peak between eyes, widening gracefully across muzzle & chin)
    # Peak starts around v=0.37 (between eyes), widens smoothly down to cheeks & chin!
    du_abs = np.abs(u - 0.5)
    v_blaze = np.clip((v - 0.375) / 0.25, 0.0, 1.5)
    # Narrow soft bridge between eyes, then flares smoothly across muzzle & lower cheeks
    half_width = np.where(
        v < 0.375,
        0.0,
        0.014 + 0.048 * np.power(np.clip((v - 0.375) / 0.16, 0.0, 1.0), 1.35)
        + 0.125 * np.power(np.clip((v - 0.50) / 0.16, 0.0, 1.0), 1.15)
        + 0.14 * np.clip((v - 0.66) / 0.22, 0.0, 1.0),
    )
    blaze_mask = np.clip((half_width - du_abs) / 0.022, 0.0, 1.0)
    # Softly round the chin/lower jaw into snowy white
    chin_mask = np.clip((v - 0.69) / 0.08, 0.0, 1.0) * np.clip(1.0 - du_abs / 0.28, 0.0, 1.0)
    blaze_mask = np.maximum(blaze_mask, chin_mask)

    img = paint_soft_mask_blend(
        img, blaze_mask, (252, 248, 241), blur_sigma=11.0, wisp_seed=112, wisp_amp=0.55, opacity=0.97
    )

    # Delicate plush white-fur micro-grain over the white blaze so it isn't flat paper white
    blaze_blur = cv2.GaussianBlur(blaze_mask, (0, 0), 10.0)
    rng = np.random.default_rng(115)
    wf = cv2.sepFilter2D(rng.normal(0, 1, (h, w)).astype(np.float32), -1, cv2.getGaussianKernel(3, 0.8), cv2.getGaussianKernel(7, 1.8))
    wf = wf / (np.std(wf) + 1e-5)
    img += wf[..., None] * blaze_blur[..., None] * 2.4

    # Soft tender peach watercolor blush under each eye
    blush = np.zeros((h, w), dtype=np.float32)
    for side in (-1.0, 1.0):
        eu = 0.5 + side * 0.086
        ev = 0.588
        blush = np.maximum(blush, np.exp(-(((u - eu) / 0.036) ** 2 + ((v - ev) / 0.022) ** 2)))
    img = paint_soft_mask_blend(img, blush, (246, 168, 166), blur_sigma=10.0, opacity=0.34)

    # Subtle soft eye-socket warmth right behind the glossy eye domes
    socket = np.zeros((h, w), dtype=np.float32)
    for side in (-1.0, 1.0):
        eu = 0.5 + side * 0.068
        ev = 0.492
        socket = np.maximum(socket, np.exp(-(((u - eu) / 0.044) ** 2 + ((v - ev) / 0.046) ** 2)))
    img = paint_soft_mask_blend(img, socket, (108, 92, 82), blur_sigma=8.0, opacity=0.22)

    # Paint sweet soft 'ω' kitten mouth directly onto smooth muzzle using PIL antialiasing
    pil_img = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    # Nose bridge philtrum + cute soft 'ω' curves centered at u=0.5, v≈0.598..0.640
    cx, cy = int(w * 0.5), int(h * 0.606)
    mouth_col = (128, 80, 74, 235)
    # Short vertical line from nose down
    draw.line([(cx, cy - 8), (cx, cy + 13)], fill=mouth_col, width=6)
    # Left & right gentle smiling U-curves ('ω')
    for side in (-1, 1):
        pts = []
        for i in range(18):
            t = i / 17.0
            px = cx + side * (t * 31.0)
            py = cy + 12.0 + math.sin(t * math.pi) * 12.5 - (t**2.2) * 5.5
            pts.append((px, py))
        draw.line(pts, fill=mouth_col, width=6, joint="curve")

    # Subtle tiny freckle/whisker dots on cheeks
    dot_col = (176, 148, 136, 135)
    for side in (-1, 1):
        for dx, dy in [(42, 6), (52, 13), (45, 20)]:
            px, py = cx + side * dx, cy + dy
            draw.ellipse([px - 2.5, py - 2.5, px + 2.5, py + 2.5], fill=dot_col)

    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=1.1))
    pil_img = Image.alpha_composite(pil_img.convert("RGBA"), overlay).convert("RGB")
    return pil_img


def make_cat_eye_texture() -> Image.Image:
    """512x512 luminous storybook golden-amber kitten eye texture."""
    s = 512
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    nx = (xx / (s - 1)) * 2.0 - 1.0
    ny = (yy / (s - 1)) * 2.0 - 1.0
    r = np.sqrt(nx * nx + ny * ny)
    ang = np.arctan2(ny, nx)

    # Base warm amber-gold iris gradient (rich warm honey below, deeper caramel above)
    img = np.zeros((s, s, 3), dtype=np.float32)
    top_iris = np.array([138, 86, 36], dtype=np.float32)
    mid_iris = np.array([218, 158, 62], dtype=np.float32)
    bot_iris = np.array([248, 214, 118], dtype=np.float32)

    t_v = np.clip((ny + 0.85) / 1.7, 0.0, 1.0)
    iris = (
        top_iris * ((1.0 - t_v) ** 1.4)[..., None]
        + mid_iris * (2.0 * t_v * (1.0 - t_v))[..., None]
        + bot_iris * (t_v ** 1.25)[..., None]
    )
    # Subtle radial iris fibers
    fibers = 0.5 + 0.5 * np.sin(ang * 28.0 + np.sin(r * 14.0) * 1.4)
    iris += (fibers[..., None] - 0.5) * 14.0

    # Deep warm outer limbal ring (soft espresso, not stark black)
    limbal = np.clip((r - 0.72) / 0.22, 0.0, 1.0)[..., None]
    limbal_col = np.array([42, 30, 22], dtype=np.float32)
    img = iris * (1.0 - limbal) + limbal_col * limbal

    # Soft velvety large kitten pupil (big adorable round pupil!)
    pupil_mask = np.clip((0.55 - r) / 0.07, 0.0, 1.0)[..., None]
    pupil_col = np.array([26, 19, 16], dtype=np.float32)
    img = img * (1.0 - pupil_mask) + pupil_col * pupil_mask

    # Soft upper eyelid shadow gradient across top of eye
    lid_shade = np.clip((-ny - 0.28) / 0.55, 0.0, 1.0)[..., None] * 0.42
    img *= 1.0 - lid_shade

    # Warm lower golden-crescent reflection inside iris
    crescent = np.exp(-((nx / 0.46) ** 2 + ((ny - 0.44) / 0.20) ** 2)) * np.clip((r - 0.42) / 0.14, 0.0, 1.0)
    img += crescent[..., None] * np.array([62, 46, 18], dtype=np.float32)

    # Crisp dreamy storybook catchlights (large upper-left oval + small lower-right sparkle)
    hl1 = np.clip(1.0 - (((nx + 0.26) / 0.20) ** 2 + ((ny + 0.28) / 0.23) ** 2), 0.0, 1.0)
    hl1 = np.clip(hl1 * 4.5, 0.0, 1.0)[..., None]
    hl2 = np.clip(1.0 - (((nx - 0.28) / 0.095) ** 2 + ((ny - 0.25) / 0.095) ** 2), 0.0, 1.0)
    hl2 = np.clip(hl2 * 4.5, 0.0, 1.0)[..., None]
    hl3 = np.exp(-(((nx - 0.02) / 0.08) ** 2 + ((ny + 0.42) / 0.05) ** 2))[..., None] * 0.45

    white = np.array([255, 253, 246], dtype=np.float32)
    img = img * (1.0 - hl1) + white * hl1
    img = img * (1.0 - hl2) + white * hl2
    img = img * (1.0 - hl3) + white * hl3

    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


def make_cat_ear_texture() -> Image.Image:
    """512x512 plush ear texture: v=0 base -> v=1 tip; u=0.5 front inner ear, u=0/1 back outer fur."""
    w, h = 512, 512
    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(156, 141, 127),
        warm_rgb=(182, 166, 148),
        cool_rgb=(128, 114, 102),
        seed=121,
        fur_strength=1.1,
    )
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h

    # Soft dark-cocoa ear tips
    tip_mask = np.clip((v - 0.55) / 0.42, 0.0, 1.0) ** 1.4
    img = paint_soft_mask_blend(img, tip_mask, (92, 78, 69), blur_sigma=12, opacity=0.72)

    # Soft rosy-blush inner ear on front face (centered around u=0.5, v=0.18..0.82)
    inner = np.exp(-(((u - 0.5) / 0.145) ** 2)) * np.clip((v - 0.06) / 0.12, 0.0, 1.0) * np.clip((0.84 - v) / 0.16, 0.0, 1.0)
    img = paint_soft_mask_blend(img, inner, (242, 190, 184), blur_sigma=8, wisp_seed=125, wisp_amp=0.35, opacity=0.92)

    # Creamy-white fuzzy inner ear tufts near lower edges
    tufts = np.exp(-(((u - 0.5) / 0.17) ** 2)) * np.exp(-(((v - 0.24) / 0.14) ** 2))
    img = paint_soft_mask_blend(img, tufts, (252, 244, 236), blur_sigma=7, wisp_seed=126, wisp_amp=0.55, opacity=0.62)

    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


def make_cat_body_texture() -> Image.Image:
    """
    1024x1024 plush watercolor cat body texture.
    u=0.5 front chest (+Z), u=0/1 rump (-Z), v=0 top back (+Y), v=1 bottom belly (-Y).
    """
    w, h = 1024, 1024
    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(162, 148, 134),
        warm_rgb=(188, 173, 154),
        cool_rgb=(134, 121, 109),
        seed=201,
        fur_strength=1.2,
    )
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h

    # Soft warm dorsal stripe along the upper back (v near 0.0..0.34, away from chest)
    du_front = np.abs(u - 0.5)
    not_chest = np.clip((du_front - 0.12) / 0.12, 0.0, 1.0)
    spine = np.exp(-((v - 0.16) / 0.14) ** 2) * not_chest
    img = paint_soft_mask_blend(img, spine, (104, 90, 79), blur_sigma=14, wisp_seed=203, wisp_amp=0.45, opacity=0.58)

    # Soft feathered curving mackerel tabby stripes along flanks (u in 0.08..0.38 and 0.62..0.92)
    flank_stripes = np.zeros((h, w), dtype=np.float32)
    for center_u in (0.14, 0.22, 0.30, 0.37, 0.63, 0.70, 0.78, 0.86):
        # Slightly curved gentle tabby arc down the flank
        curve_u = center_u + (0.025 if center_u < 0.5 else -0.025) * np.sin((v - 0.15) * math.pi * 1.4)
        band = np.exp(-((u - curve_u) / 0.017) ** 2)
        v_env = np.clip((v - 0.06) / 0.12, 0.0, 1.0) * np.clip((0.72 - v) / 0.16, 0.0, 1.0)
        flank_stripes = np.maximum(flank_stripes, band * v_env)
    img = paint_soft_mask_blend(img, flank_stripes, (78, 66, 56), blur_sigma=8.0, wisp_seed=207, wisp_amp=0.52, opacity=0.80)

    # Fluffy creamy-white chest bib (u around 0.5) + soft white belly (v near bottom)
    chest_width = 0.155 + 0.055 * np.sin(np.clip(v, 0.0, 1.0) * math.pi)
    chest_mask = np.clip((chest_width - du_front) / 0.03, 0.0, 1.0) * np.clip((v - 0.16) / 0.12, 0.0, 1.0)
    belly_mask = np.clip((v - 0.69) / 0.10, 0.0, 1.0)
    white_mask = np.maximum(chest_mask, belly_mask)
    img = paint_soft_mask_blend(img, white_mask, (252, 248, 241), blur_sigma=13, wisp_seed=211, wisp_amp=0.58, opacity=0.96)

    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


def make_cat_leg_texture(is_white_leg: bool, seed: int) -> Image.Image:
    """
    512x512 plush kitten leg texture. v=0 top (shoulder/hip) -> v=1 bottom (paw).
    If is_white_leg=True (cat_leg_fl, cat_leg_br): pure natural soft creamy-white fur (no boot cuff!).
    If is_white_leg=False (cat_leg_fr, cat_leg_bl): warm tabby with soft feathered stripes + white toes/paw.
    """
    w, h = 512, 512
    if is_white_leg:
        img = make_plush_watercolor_base(
            w, h,
            base_rgb=(251, 247, 240),
            warm_rgb=(255, 252, 246),
            cool_rgb=(236, 229, 220),
            seed=seed,
            fur_strength=0.65,
        )
        # Subtle warm cream shading near the very top joint so it melts softly into the body
        yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
        top_warm = np.exp(-((yy / 0.16) ** 2))
        img = paint_soft_mask_blend(img, np.broadcast_to(top_warm, (h, w)), (236, 228, 217), blur_sigma=10, opacity=0.35)
        return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")

    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(162, 148, 134),
        warm_rgb=(186, 170, 152),
        cool_rgb=(135, 122, 110),
        seed=seed,
        fur_strength=1.1,
    )
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h

    # 3 soft feathered tabby bands down the leg
    bands = np.zeros((h, w), dtype=np.float32)
    for bv in (0.24, 0.44, 0.62):
        bands = np.maximum(bands, np.exp(-((v - bv) / 0.048) ** 2))
    img = paint_soft_mask_blend(img, bands, (92, 79, 69), blur_sigma=6.5, wisp_seed=seed + 3, wisp_amp=0.45, opacity=0.68)

    # Adorable soft creamy-white paw at the bottom (v > 0.72)
    paw_mask = np.clip((v - 0.71) / 0.07, 0.0, 1.0)
    img = paint_soft_mask_blend(img, paw_mask, (252, 248, 241), blur_sigma=8.0, wisp_seed=seed + 7, wisp_amp=0.52, opacity=0.97)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


def make_cat_tail_texture() -> Image.Image:
    """512x512 plush kitten tail texture. v=0 tail base -> v=1 tail tip."""
    w, h = 512, 512
    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(160, 146, 132),
        warm_rgb=(185, 170, 152),
        cool_rgb=(132, 119, 107),
        seed=250,
        fur_strength=1.15,
    )
    yy, _ = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h

    rings = np.zeros((h, w), dtype=np.float32)
    for rv in (0.18, 0.34, 0.50, 0.66, 0.80):
        rings = np.maximum(rings, np.exp(-((v - rv) / 0.042) ** 2))
    img = paint_soft_mask_blend(img, rings, (88, 75, 65), blur_sigma=6.0, wisp_seed=255, wisp_amp=0.45, opacity=0.72)

    # Soft dark-cocoa plush tail tip
    tip = np.clip((v - 0.84) / 0.09, 0.0, 1.0)
    img = paint_soft_mask_blend(img, tip, (78, 66, 58), blur_sigma=8.0, wisp_seed=258, wisp_amp=0.42, opacity=0.88)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


def make_fabric_texture(
    base_rgb: tuple[int, int, int],
    warm_rgb: tuple[int, int, int],
    cool_rgb: tuple[int, int, int],
    seed: int,
    weave: float = 0.35,
    size: int = 512,
) -> Image.Image:
    img = make_plush_watercolor_base(size, size, base_rgb, warm_rgb, cool_rgb, seed, fur_strength=0.0)
    if weave > 0:
        yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
        pat = (np.sin(xx * 0.7) * np.sin(yy * 0.7)) * 3.5 * weave
        img += pat[..., None]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


# ---------------------------------------------------------------------------
# Kid Avatar Hand-Painted Watercolor Textures
# ---------------------------------------------------------------------------


def make_kid_face_texture() -> Image.Image:
    """
    1024x1024 storybook chibi child face texture (u=0.5 is front +Z, v=0 top -> v=1 bottom).
    Luminous warm creamy-peach skin with rosy watercolor blushes, soft curved eyebrows,
    subtle eye-socket warmth (paired with glossy curved 3D storybook eye domes!), and a joyful smile.
    """
    w, h = 1024, 1024
    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(254, 226, 202),  # luminous warm creamy-peach storybook skin
        warm_rgb=(255, 236, 218),
        cool_rgb=(245, 210, 188),
        seed=301,
        fur_strength=0.0,
    )
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h

    # Soft warm face glow across cheeks & forehead
    cheek_warm = np.exp(-(((u - 0.5) / 0.25) ** 2 + ((v - 0.56) / 0.25) ** 2))
    img = paint_soft_mask_blend(img, cheek_warm, (255, 236, 218), blur_sigma=20, opacity=0.40)

    # Rich rosy-peach watercolor cheek blushes (soft radial blooms, ZERO floating discs!)
    blush = np.zeros((h, w), dtype=np.float32)
    for side in (-1.0, 1.0):
        bu = 0.5 + side * 0.088
        bv = 0.635
        blush = np.maximum(blush, np.exp(-(((u - bu) / 0.044) ** 2 + ((v - bv) / 0.026) ** 2)))
    img = paint_soft_mask_blend(img, blush, (250, 146, 152), blur_sigma=13.0, opacity=0.66)

    # Subtle cute warm nose peach dot right in center
    nose_tint = np.exp(-(((u - 0.5) / 0.015) ** 2 + ((v - 0.605) / 0.011) ** 2))
    img = paint_soft_mask_blend(img, nose_tint, (240, 174, 154), blur_sigma=5.0, opacity=0.50)

    pil_img = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB").convert("RGBA")
    face_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(face_layer)

    # Soft gentle arched warm-chestnut eyebrows (high & clear below the raised bangs!)
    for side in (-1, 1):
        ex = int(w * (0.5 + side * 0.060))
        ey = int(h * 0.558)
        brow_pts = []
        for i in range(15):
            t = i / 14.0
            bx = ex + side * (-24 + t * 48)
            by = ey - 58 - math.sin(t * math.pi) * 8.5
            brow_pts.append((bx, by))
        draw.line(brow_pts, fill=(84, 58, 48, 225), width=6, joint="curve")

        # Soft upper eyelash accent right behind the glossy eye domes
        lash_pts = []
        for i in range(17):
            t = i / 16.0
            ang = math.pi * (1.06 - t * 1.12)
            lx = ex + math.cos(ang) * 34
            ly = ey - math.sin(ang) * 38
            lash_pts.append((lx, ly))
        draw.line(lash_pts, fill=(58, 38, 32, 235), width=7, joint="curve")

    # Sweet joyful storybook coral-rose smile (clearly readable & warm!)
    mx, my = int(w * 0.5), int(h * 0.668)
    smile_pts = []
    for i in range(21):
        t = i / 20.0
        sx = mx + (t - 0.5) * 62.0
        sy = my + math.sin(t * math.pi) * 18.0
        smile_pts.append((sx, sy))
    draw.line(smile_pts, fill=(214, 98, 94, 245), width=7, joint="curve")

    # Tiny soft blush highlight shimmer inside cheeks
    for side in (-1, 1):
        bx = int(w * (0.5 + side * 0.088))
        by = int(h * 0.638)
        draw.ellipse([bx - 10, by - 5, bx + 10, by + 5], fill=(255, 222, 224, 115))

    face_layer = face_layer.filter(ImageFilter.GaussianBlur(radius=0.8))
    pil_img = Image.alpha_composite(pil_img, face_layer).convert("RGB")
    return pil_img


def make_kid_eye_texture() -> Image.Image:
    """512x512 bright, open, joyful storybook child eye texture (warm dark-espresso & caramel glow)."""
    s = 512
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    nx = (xx / (s - 1)) * 2.0 - 1.0
    ny = (yy / (s - 1)) * 2.0 - 1.0
    r = np.sqrt(nx * nx + ny * ny)

    # Warm rich dark espresso-brown upper iris blending to glowing warm caramel below
    top_col = np.array([42, 29, 25], dtype=np.float32)
    mid_col = np.array([78, 50, 38], dtype=np.float32)
    bot_col = np.array([176, 116, 72], dtype=np.float32)

    t_v = np.clip((ny + 0.65) / 1.55, 0.0, 1.0)
    img = (
        top_col * ((1.0 - t_v) ** 1.3)[..., None]
        + mid_col * (2.0 * t_v * (1.0 - t_v))[..., None]
        + bot_col * (t_v ** 1.5)[..., None]
    )

    # Deep velvety pupil center
    pupil = np.clip((0.52 - r) / 0.10, 0.0, 1.0)[..., None]
    img = img * (1.0 - pupil) + np.array([28, 20, 18], dtype=np.float32) * pupil

    # Soft dark outer edge frame
    rim = np.clip((r - 0.78) / 0.18, 0.0, 1.0)[..., None]
    img = img * (1.0 - rim) + np.array([40, 28, 24], dtype=np.float32) * rim

    # Warm lower golden-caramel crescent bounce
    crescent = np.exp(-((nx / 0.44) ** 2 + ((ny - 0.46) / 0.22) ** 2)) * np.clip((r - 0.36) / 0.14, 0.0, 1.0)
    img += crescent[..., None] * np.array([64, 42, 20], dtype=np.float32)

    # Big bright cheerful starlight catchlights (instantly makes eyes bright, open & alive!)
    hl1 = np.clip((1.0 - (((nx + 0.26) / 0.24) ** 2 + ((ny + 0.28) / 0.27) ** 2)) * 4.5, 0.0, 1.0)[..., None]
    hl2 = np.clip((1.0 - (((nx - 0.28) / 0.11) ** 2 + ((ny - 0.26) / 0.11) ** 2)) * 4.5, 0.0, 1.0)[..., None]
    white = np.array([255, 254, 248], dtype=np.float32)
    img = img * (1.0 - hl1) + white * hl1
    img = img * (1.0 - hl2) + white * hl2

    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


def make_kid_hair_texture() -> Image.Image:
    """512x512 warm dark-chestnut/espresso hair with soft silky watercolor sheen."""
    w, h = 512, 512
    img = make_plush_watercolor_base(
        w, h,
        base_rgb=(64, 48, 42),     # warm deep chestnut-espresso (softer & warmer than harsh black!)
        warm_rgb=(88, 66, 56),
        cool_rgb=(48, 36, 33),
        seed=320,
        fur_strength=0.95,
    )
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h

    # Soft watercolor anime/storybook halo highlight band across upper crown
    halo = np.exp(-((v - 0.30) / 0.075) ** 2) * (0.65 + 0.35 * np.sin(u * math.pi * 14.0))
    img = paint_soft_mask_blend(img, halo, (124, 94, 80), blur_sigma=7.0, opacity=0.52)

    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), mode="RGB")


# ---------------------------------------------------------------------------
# MODEL 1: XIAO LI — Soft Plush Storybook Tabby Kitten (tabby_cat.glb)
# ---------------------------------------------------------------------------


def build_cat_ear(side: float, mat_name: str) -> MeshData:
    """
    Smoothly lofted curved plush cat ear with softly rounded tip & gently cupped front.
    side = -1 for ear_l (X < 0), +1 for ear_r (X > 0).
    """
    # Centerline curving softly upward & slightly outward from crown
    k = 18
    u_segs = 28
    u = np.linspace(0.0, 1.0, u_segs + 1)
    theta = (u - 0.5) * 2.0 * np.pi
    v_vals = np.linspace(0.0, 1.0, k)

    pos = np.zeros((k, u_segs + 1, 3), dtype=np.float64)
    uv = np.zeros((k, u_segs + 1, 2), dtype=np.float64)

    for vi, t in enumerate(v_vals):
        # Smooth organic taper with softly rounded plush tip!
        if t < 0.04:
            scale_r = max(1e-4, math.sqrt(t / 0.04) * 0.95)
        elif t > 0.82:
            # Soft rounded ear tip (not a sharp spike!)
            u_tip = (t - 0.82) / 0.18
            scale_r = math.sqrt(max(1e-6, 1.0 - u_tip * u_tip)) * 0.34
        else:
            scale_r = 1.0 - 0.66 * ((t - 0.04) / 0.78) ** 1.12

        rx = 0.135 * scale_r
        rz = 0.088 * scale_r

        # Ear sits nicely on top-sides of head (center_y ~ 1.18..1.44, z ~ 0.18)
        cx = side * (0.205 + t * 0.095)
        cy = 1.155 + t * 0.285
        cz = 0.165 + math.sin(t * math.pi) * 0.025 + t * 0.015

        # Gentle outward ear tilt + forward opening toward +Z
        local_x = np.sin(theta) * rx
        local_z = np.cos(theta) * rz

        # Softly cup the front inner ear concave (cos(theta) > 0) for organic depth
        front_cup = np.maximum(0.0, np.cos(theta)) ** 1.6
        cup_depth = 0.028 * math.sin(t * math.pi) * scale_r
        local_z = local_z - front_cup * cup_depth

        # Rotate cross-section slightly outward around Y and Z
        yaw = -side * 0.34
        roll = -side * 0.24
        px = local_x * math.cos(yaw) + local_z * math.sin(yaw)
        pz = -local_x * math.sin(yaw) + local_z * math.cos(yaw)
        py = -px * math.sin(roll) * 0.35

        pos[vi, :, 0] = cx + px
        pos[vi, :, 1] = cy + py
        pos[vi, :, 2] = cz + pz
        uv[vi, :, 0] = u
        uv[vi, :, 1] = t

    return make_grid_surface(pos, uv, mat_name, closed_check=True)


def build_cat_leg(cx: float, cz: float, mat_name: str, is_front: bool) -> MeshData:
    """
    Smooth organic plush kitten leg (Y: 0.00..0.44) tucked seamlessly inside body
    with gentle ankle taper and cute 3-toed scalloped soft paw resting flat at Y=0.
    """
    def paw_scallop(theta: np.ndarray) -> np.ndarray:
        # Subtle cute 3-toe plush ripple on the front (+Z, theta near 0)
        front = np.exp(-((theta / 0.95) ** 2))
        toes = 1.0 + 0.055 * front * np.cos(theta * 5.2) + 0.12 * front
        return toes

    def upper_flare(theta: np.ndarray) -> np.ndarray:
        return 1.0 + (0.08 if not is_front else 0.04) * np.cos(theta - math.pi)

    z_shift = 0.028 if is_front else 0.022
    rings = [
        (cx, 0.435, cz - 0.01, 0.118, 0.128, upper_flare),
        (cx, 0.365, cz - 0.005, 0.112, 0.120, upper_flare),
        (cx, 0.285, cz, 0.096, 0.102, None),
        (cx, 0.205, cz + 0.004, 0.084, 0.089, None),
        (cx, 0.130, cz + 0.008, 0.079, 0.085, None),
        (cx, 0.080, cz + z_shift * 0.7, 0.088, 0.102, paw_scallop),
        (cx, 0.040, cz + z_shift, 0.095, 0.112, paw_scallop),
        (cx, 0.012, cz + z_shift, 0.084, 0.098, paw_scallop),
        (cx, 0.000, cz + z_shift, 0.062, 0.072, None),
    ]
    return make_vertical_loft(rings, mat_name, u_segs=32, cap_top=True, cap_bottom=True)


def build_cat_eye_dome(side: float, mat_name: str) -> MeshData:
    """Smooth glossy slightly-curved eye dome nestled gently on the cat's face."""
    u_segs, v_segs = 28, 22
    u = np.linspace(0.0, 1.0, u_segs + 1)
    v = np.linspace(0.0, 1.0, v_segs + 1)
    uu, vv = np.meshgrid(u, v)

    # Polar disc projected onto a gentle convex dome so UV maps [0,1]x[0,1] cleanly to the iris texture
    ang = uu * 2.0 * np.pi
    rad = vv  # 0 at center, 1 at rim
    dx = np.cos(ang) * rad
    dy = np.sin(ang) * rad

    rx, ry = 0.092, 0.098
    # Gentle dome bulge outward along local +Z, curving slightly back at edges
    dz = np.sqrt(np.maximum(0.0, 1.0 - 0.72 * rad * rad)) * 0.056

    pts = np.stack([dx * rx, dy * ry, dz], axis=-1)
    # Orient snugly onto the kitten's front-side cheek curve
    pts = rotate_points(pts, (-5.0, side * 19.5, side * -3.5))
    pts[..., 0] += side * 0.145
    pts[..., 1] += 0.968
    pts[..., 2] += 0.505

    uv = np.stack([0.5 + dx * 0.49, 0.5 - dy * 0.49], axis=-1)
    return make_grid_surface(pts, uv, mat_name, closed_check=False)


def build_tabby_cat() -> None:
    print("Sculpting & painting soft storybook Xiao Li (tabby_cat.glb)...")

    # Textures
    tex_head = make_cat_head_texture()
    tex_eye = make_cat_eye_texture()
    tex_ear = make_cat_ear_texture()
    tex_body = make_cat_body_texture()
    tex_leg_white = make_cat_leg_texture(is_white_leg=True, seed=221)
    tex_leg_tabby = make_cat_leg_texture(is_white_leg=False, seed=229)
    tex_tail = make_cat_tail_texture()
    tex_scarf = make_fabric_texture((232, 98, 92), (246, 122, 114), (204, 74, 72), seed=260, weave=0.45)
    tex_bow = make_fabric_texture((242, 118, 126), (252, 146, 152), (218, 92, 102), seed=262, weave=0.35)
    tex_hat = make_fabric_texture((238, 198, 116), (248, 214, 138), (214, 170, 90), seed=264, weave=0.75)

    materials = [
        MaterialSpec("fur_head", image=tex_head, roughness=0.94),
        MaterialSpec("fur_body", image=tex_body, roughness=0.94),
        MaterialSpec("fur_ear", image=tex_ear, roughness=0.94),
        MaterialSpec("fur_leg_white", image=tex_leg_white, roughness=0.94),
        MaterialSpec("fur_leg_tabby", image=tex_leg_tabby, roughness=0.94),
        MaterialSpec("fur_tail", image=tex_tail, roughness=0.94),
        MaterialSpec("eye_cat", image=tex_eye, roughness=0.12, metallic=0.0),
        MaterialSpec("pink_soft", base_color=rgb_srgb(236, 156, 158), roughness=0.76),
        MaterialSpec("fur_whisker", base_color=rgb_srgb(252, 248, 240, 0.72), roughness=0.85, alpha_mode="BLEND"),
        MaterialSpec("scarf_red", image=tex_scarf, roughness=0.88),
        MaterialSpec("gold_bell", base_color=rgb_srgb(245, 202, 86), metallic=0.72, roughness=0.28),
        MaterialSpec("bow_coral", image=tex_bow, roughness=0.86),
        MaterialSpec("straw_gold", image=tex_hat, roughness=0.88),
        MaterialSpec("hat_band", base_color=rgb_srgb(104, 178, 224), roughness=0.86),
    ]

    # --- 1. Head (single smooth plush peach-contoured kitten head, ZERO balloon cheeks!) ---
    def deform_cat_head(x, y, z, theta, phi):
        # Soft gentle kitten cheek widening below eyes (subtle like cat_concept_hero.jpg, NOT bulging!)
        lower = np.exp(-(((y + 0.09) / 0.18) ** 2))
        x = x * (1.0 + 0.085 * lower)
        # Soft slightly flatter cozy top crown
        crown = np.maximum(0.0, y / 0.34)
        y = y - 0.025 * (crown ** 3)
        # Gentle soft chin taper at very bottom
        chin = np.maximum(0.0, -y / 0.34)
        x = x * (1.0 - 0.14 * (chin ** 2.2))
        z = z * (1.0 - 0.06 * (chin ** 2.2))
        # Subtle soft muzzle cushion protruding gently in front (+Z)
        front = np.maximum(0.0, z / 0.36)
        muzzle_pad = np.exp(-(((x / 0.16) ** 2) + (((y + 0.095) / 0.115) ** 2))) * (front ** 1.4)
        z = z + 0.052 * muzzle_pad
        # Very soft cheek puffs right beside nose (delicate & integrated, NOT separate spheres)
        for sx in (-0.068, 0.068):
            puff = np.exp(-((((x - sx) / 0.062) ** 2) + (((y + 0.108) / 0.052) ** 2))) * (front ** 1.6)
            z = z + 0.022 * puff
        return x, y, z

    head_mesh = make_sculpted_sphere(
        center=(0.0, 0.96, 0.21),
        radii=(0.375, 0.338, 0.348),
        material_name="fur_head",
        u_segs=64,
        v_segs=44,
        deform=deform_cat_head,
        normal_blend=0.58,
    )

    # Cute soft rounded heart-triangle pink nose nestled naturally on muzzle
    def deform_nose(x, y, z, theta, phi):
        taper = np.clip((0.025 - y) / 0.05, 0.0, 1.0)
        x = x * (1.05 - 0.45 * taper)
        return x, y, z

    nose_mesh = make_sculpted_sphere(
        center=(0.0, 0.892, 0.592),
        radii=(0.044, 0.031, 0.028),
        material_name="pink_soft",
        u_segs=22,
        v_segs=16,
        deform=deform_nose,
    )

    eye_l_mesh = build_cat_eye_dome(-1.0, "eye_cat")
    eye_r_mesh = build_cat_eye_dome(+1.0, "eye_cat")
    ear_l_mesh = build_cat_ear(-1.0, "fur_ear")
    ear_r_mesh = build_cat_ear(+1.0, "fur_ear")

    # Whisper-delicate curved cream-white whiskers (super fine tapered wisps!)
    whisker_nodes: list[NodeSpec] = []
    for side, s_tag in [(-1.0, "l"), (1.0, "r")]:
        for wi, (y0, y1, z1, x1) in enumerate([
            (0.862, 0.878, 0.525, 0.38),
            (0.842, 0.824, 0.515, 0.365),
        ], start=1):
            curve = eval_bezier([
                (side * 0.115, y0, 0.558),
                (side * 0.24, (y0 + y1) * 0.5 + 0.012, 0.555),
                (side * x1, y1, z1),
            ], n=12)
            rads = np.linspace(0.0046, 0.0014, len(curve))
            whisker_nodes.append(
                NodeSpec(f"whisk_{s_tag}{wi}", mesh=make_curve_tube(curve, rads, "fur_whisker", u_segs=8))
            )

    cat_head_node = NodeSpec(
        "cat_head",
        children=[
            NodeSpec("head_skull", mesh=head_mesh),
            NodeSpec("nose", mesh=nose_mesh),
            NodeSpec("eye_iris_l", mesh=eye_l_mesh),
            NodeSpec("eye_iris_r", mesh=eye_r_mesh),
            NodeSpec("ear_l", children=[NodeSpec("ear_l_mesh", mesh=ear_l_mesh)]),
            NodeSpec("ear_r", children=[NodeSpec("ear_r_mesh", mesh=ear_r_mesh)]),
            *whisker_nodes,
        ],
    )

    # --- 2. Organic Cozy Kitten Body ---
    def deform_cat_body(x, y, z, theta, phi):
        # Taper gently toward chest/shoulders (+Z) and keep plump rounded cozy haunches (-Z)
        front_t = np.clip((z + 0.42) / 0.84, 0.0, 1.0)
        width_mod = 0.90 + 0.16 * np.sin(front_t * math.pi) - 0.08 * (front_t ** 2)
        x = x * width_mod
        # Slight soft arch along back & slightly lifted cozy chest
        y = y + 0.045 * front_t - 0.025 * ((front_t - 0.5) ** 2)
        # Flatten belly gently so legs meet body seamlessly
        belly = np.maximum(0.0, -y / 0.28)
        y = y + 0.032 * (belly ** 2.4)
        return x, y, z

    body_mesh = make_sculpted_sphere(
        center=(0.0, 0.48, -0.02),
        radii=(0.315, 0.275, 0.435),
        material_name="fur_body",
        u_segs=56,
        v_segs=40,
        deform=deform_cat_body,
        normal_blend=0.35,
    )
    cat_body_node = NodeSpec("cat_body", children=[NodeSpec("body_core", mesh=body_mesh)])

    # --- 3. Four Organic Plush Legs (Exact markings: FL & BR plain white; FR & BL tabby + white paws!) ---
    cat_leg_fl = NodeSpec("cat_leg_fl", children=[NodeSpec("leg_fl_mesh", mesh=build_cat_leg(-0.165, 0.225, "fur_leg_white", is_front=True))])
    cat_leg_fr = NodeSpec("cat_leg_fr", children=[NodeSpec("leg_fr_mesh", mesh=build_cat_leg(+0.165, 0.225, "fur_leg_tabby", is_front=True))])
    cat_leg_bl = NodeSpec("cat_leg_bl", children=[NodeSpec("leg_bl_mesh", mesh=build_cat_leg(-0.175, -0.235, "fur_leg_tabby", is_front=False))])
    cat_leg_br = NodeSpec("cat_leg_br", children=[NodeSpec("leg_br_mesh", mesh=build_cat_leg(+0.175, -0.235, "fur_leg_white", is_front=False))])

    # --- 4. Fluffy S-Curved Plush Tail (gracefully peeking up & gently curved right like portrait!) ---
    tail_curve = eval_bezier([
        (0.0, 0.50, -0.37),
        (0.03, 0.60, -0.60),
        (0.11, 0.94, -0.66),
        (0.19, 1.18, -0.52),
    ], n=28)
    t_tail = np.linspace(0.0, 1.0, len(tail_curve))
    # Plush thickness swelling softly toward rounded fluffy tip
    tail_r = 0.064 + 0.018 * np.sin(t_tail * math.pi * 0.85) + 0.012 * (t_tail ** 1.6)
    cat_tail_node = NodeSpec(
        "cat_tail",
        children=[NodeSpec("tail_main", mesh=make_curve_tube(tail_curve, tail_r, "fur_tail", u_segs=22))],
    )

    # --- 5. Equippable Soft Accessories (acc_scarf, acc_bow, acc_hat) ---
    # Coral-red soft draped neckerchief snugly around neck + cute side tie + prominent golden bell!
    scarf_ring = make_torus(
        center=(0.0, 0.708, 0.175),
        major_r=0.228,
        minor_r=0.044,
        material_name="scarf_red",
        u_segs=38,
        v_segs=18,
        rot_deg=(15.0, 0.0, 0.0),
        scale_xyz=(1.04, 0.90, 1.06),
    )
    # Soft fluttering side scarf tails on viewer's right-back like cat_concept_hero.jpg
    tie1 = make_curve_tube(
        eval_bezier([(0.21, 0.73, 0.12), (0.31, 0.78, 0.06), (0.39, 0.84, 0.01)], 14),
        np.array([[0.028, 0.014]] * 14) * np.linspace(0.7, 1.15, 14)[:, None],
        "scarf_red",
        u_segs=14,
    )
    tie2 = make_curve_tube(
        eval_bezier([(0.21, 0.71, 0.12), (0.31, 0.70, 0.05), (0.39, 0.67, -0.01)], 14),
        np.array([[0.026, 0.013]] * 14) * np.linspace(0.7, 1.10, 14)[:, None],
        "scarf_red",
        u_segs=14,
    )
    # Charming round golden jingle bell hanging cleanly in front of the coral scarf!
    bell_clasp = make_torus((0.0, 0.672, 0.432), 0.020, 0.006, "gold_bell", u_segs=18, v_segs=10, rot_deg=(0, 90, 0))
    bell_body = make_sculpted_sphere((0.0, 0.612, 0.448), (0.058, 0.058, 0.058), "gold_bell", u_segs=26, v_segs=18)
    bell_ring = make_torus((0.0, 0.612, 0.448), 0.058, 0.009, "gold_bell", u_segs=26, v_segs=10)
    acc_scarf = NodeSpec(
        "acc_scarf",
        children=[
            NodeSpec("scarf_ring", mesh=scarf_ring),
            NodeSpec("scarf_tie_1", mesh=tie1),
            NodeSpec("scarf_tie_2", mesh=tie2),
            NodeSpec("scarf_bell_clasp", mesh=bell_clasp),
            NodeSpec("scarf_bell", mesh=bell_body),
            NodeSpec("scarf_bell_ring", mesh=bell_ring),
        ],
    )

    # Soft puffed coral ribbon bow nestled gently beside right ear
    bow_knot = make_sculpted_sphere((0.165, 1.255, 0.305), (0.044, 0.042, 0.042), "bow_coral", u_segs=20, v_segs=14)
    bow_l = make_superellipsoid((0.095, 1.275, 0.305), (0.078, 0.054, 0.036), "bow_coral", 0.65, 0.65, 22, 16, rot_xyz=(12, -16, 18))
    bow_r = make_superellipsoid((0.235, 1.235, 0.295), (0.078, 0.054, 0.036), "bow_coral", 0.65, 0.65, 22, 16, rot_xyz=(12, 18, -22))
    acc_bow = NodeSpec(
        "acc_bow",
        children=[
            NodeSpec("bow_knot", mesh=bow_knot),
            NodeSpec("bow_l", mesh=bow_l),
            NodeSpec("bow_r", mesh=bow_r),
        ],
    )

    # Soft warm sunlit straw hat resting snugly on top of head
    hat_brim = make_vertical_loft(
        [
            (0.0, 1.325, 0.20, 0.145, 0.145, None),
            (0.0, 1.318, 0.20, 0.245, 0.245, None),
            (0.0, 1.300, 0.20, 0.258, 0.258, None),
            (0.0, 1.292, 0.20, 0.145, 0.145, None),
        ],
        "straw_gold",
        u_segs=36,
    )
    hat_crown = make_superellipsoid((0.0, 1.385, 0.20), (0.148, 0.088, 0.148), "straw_gold", 0.55, 0.95, 32, 22)
    hat_ribbon = make_torus((0.0, 1.335, 0.20), 0.147, 0.017, "hat_band", u_segs=36, v_segs=12)
    acc_hat = NodeSpec(
        "acc_hat",
        children=[
            NodeSpec("hat_brim", mesh=hat_brim),
            NodeSpec("hat_crown", mesh=hat_crown),
            NodeSpec("hat_ribbon", mesh=hat_ribbon),
        ],
    )

    out_path = os.path.join(MODELS_DIR, "tabby_cat.glb")
    write_glb(
        out_path,
        [cat_body_node, cat_head_node, cat_leg_fl, cat_leg_fr, cat_leg_bl, cat_leg_br, cat_tail_node, acc_scarf, acc_bow, acc_hat],
        materials,
    )
    print(f"  -> Wrote {out_path} ({os.path.getsize(out_path):,} bytes)")


# ---------------------------------------------------------------------------
# MODEL 2: STORYBOOK CHIBI KID AVATAR (kid_avatar.glb)
# ---------------------------------------------------------------------------


def build_kid_hair_cap() -> MeshData:
    """
    Smooth, airy, non-bulky storybook chibi hair cap:
    - Cleanly closed top crown (ZERO pole gap/dark spot!)
    - Raised, feathery arched front bangs (phi ~ 0.34*pi) leaving the forehead, eyebrows & big sparkling eyes 100% open and visible even from high 3/4 camera angles!
    - Cute gently tucked side hair framing the little ears & cozy rounded back bob.
    """
    u_segs, v_segs = 64, 44
    u = np.linspace(0.0, 1.0, u_segs + 1)
    v = np.linspace(0.0, 1.0, v_segs + 1)
    uu, vv = np.meshgrid(u, v)

    theta = (uu - 0.5) * 2.0 * np.pi  # 0 at front (+Z), +-pi at back (-Z)
    abs_t = np.abs(theta)

    # Raised airy front bangs well above eyebrows, gentle ear cutout on sides, cozy bob in back
    front_weight = np.exp(-((abs_t / 0.88) ** 2.8))
    ear_arch = np.exp(-(((abs_t - 1.52) / 0.28) ** 2))
    side_lock = np.exp(-(((abs_t - 1.08) / 0.24) ** 2))

    # Cute soft side-parted feathered bangs scallop
    part_notch = 0.036 * np.exp(-(((theta + 0.22) / 0.16) ** 2))
    bang_wisp = (
        0.022 * np.cos(theta * 6.0 + 0.6)
        + 0.012 * np.sin(theta * 11.0)
        - part_notch
    ) * front_weight

    phi_max = (
        0.71 * np.pi * (1.0 - front_weight)
        + (0.345 * np.pi + bang_wisp) * front_weight
        + 0.055 * np.pi * side_lock
        - 0.075 * np.pi * ear_arch
    )

    # Last 3 rings tuck cleanly inward into the skull so there is no raw edge
    in_tuck = np.clip((vv - 0.88) / 0.12, 0.0, 1.0)
    phi = np.minimum(vv / 0.88, 1.0) * phi_max

    # Sleek, soft silhouette (not helmet-bulky!)
    r_inflate = (1.055 + 0.028 * np.sin(phi)) * (1.0 - 0.10 * in_tuck)
    strand = 1.0 + 0.006 * np.sin(theta * 18.0) * (np.sin(phi) ** 1.4) * (1.0 - in_tuck)

    rx, ry, rz = 0.308, 0.296, 0.296
    sin_phi = np.sin(phi)
    x = sin_phi * np.sin(theta) * rx * r_inflate * strand
    y = np.cos(phi) * ry * r_inflate
    z = sin_phi * np.cos(theta) * rz * r_inflate * strand - 0.010

    # Ensure exact single closed vertex at crown pole (v=0) so no dark pinhole ever appears!
    x[0, :] = 0.0
    y[0, :] = ry * 1.055
    z[0, :] = -0.010

    pos = np.stack([x, y + 1.152, z], axis=-1)
    uv = np.stack([uu, vv], axis=-1)
    return make_grid_surface(
        pos,
        uv,
        "hair_espresso",
        closed_check=False,
        blend_center=(0.0, 1.152, -0.010),
        blend_radii=(0.325, 0.312, 0.312),
        blend_weight=0.45,
    )


def build_kid_eye_dome(side: float, mat_name: str) -> MeshData:
    """Bright, open, softly curved glossy storybook child eye dome resting snugly on the chibi face."""
    u_segs, v_segs = 28, 20
    u = np.linspace(0.0, 1.0, u_segs + 1)
    v = np.linspace(0.0, 1.0, v_segs + 1)
    uu, vv = np.meshgrid(u, v)

    ang = uu * 2.0 * np.pi
    rad = vv
    dx = np.cos(ang) * rad
    dy = np.sin(ang) * rad

    rx, ry = 0.056, 0.064
    dz = np.sqrt(np.maximum(0.0, 1.0 - 0.96 * rad * rad)) * 0.044

    pts = np.stack([dx * rx, dy * ry, dz], axis=-1)
    pts = rotate_points(pts, (-4.0, side * 19.0, 0.0))
    pts[..., 0] += side * 0.104
    pts[..., 1] += 1.096
    pts[..., 2] += 0.242

    uv = np.stack([0.5 + dx * 0.49, 0.5 - dy * 0.49], axis=-1)
    return make_grid_surface(pts, uv, mat_name, closed_check=False)


def build_kid_arm(side: float) -> tuple[MeshData, MeshData, MeshData]:
    """Organic puffed sleeve, smooth tapered soft forearm, and cute rounded plush chibi hand."""
    # Exact side convention matching existing kid_avatar.glb: kid_arm_l is X < 0, kid_arm_r is X > 0
    sh_x = side * 0.215
    sh_y = 0.815

    # Puffed short sky-blue sleeve (smooth gentle bell curve)
    sleeve_rings = [
        (sh_x, sh_y, 0.0, 0.068, 0.068, None),
        (sh_x + side * 0.022, sh_y - 0.045, 0.002, 0.082, 0.080, None),
        (sh_x + side * 0.042, sh_y - 0.105, 0.004, 0.078, 0.076, None),
        (sh_x + side * 0.052, sh_y - 0.145, 0.005, 0.068, 0.066, None),
    ]
    sleeve = make_vertical_loft(sleeve_rings, "shirt_sky", u_segs=26, cap_top=True, cap_bottom=True)

    # Smooth gently relaxed forward-curving plush arm
    arm_curve = eval_bezier([
        (sh_x + side * 0.038, sh_y - 0.115, 0.005),
        (sh_x + side * 0.072, sh_y - 0.215, 0.026),
        (sh_x + side * 0.082, sh_y - 0.312, 0.056),
    ], n=16)
    arm_r = np.linspace(0.054, 0.044, len(arm_curve))
    arm = make_curve_tube(arm_curve, arm_r, "skin_warm", u_segs=22)

    # Cute soft rounded plush chibi hand (gentle oval, no rigid splayed protrusion)
    hand = make_sculpted_sphere(
        center=(sh_x + side * 0.084, sh_y - 0.344, 0.064),
        radii=(0.052, 0.055, 0.052),
        material_name="skin_warm",
        u_segs=24,
        v_segs=18,
        normal_blend=0.55,
    )
    return sleeve, arm, hand


def build_kid_leg(side: float) -> list[NodeSpec]:
    """Organic shorts cuff -> smooth tapered leg -> cozy knit sock -> soft rounded canvas sneaker."""
    lx = side * 0.112
    tag = "l" if side < 0 else "r"

    cuff = make_vertical_loft(
        [
            (lx, 0.455, 0.0, 0.095, 0.098, None),
            (lx, 0.385, 0.0, 0.092, 0.095, None),
            (lx, 0.315, 0.0, 0.085, 0.088, None),
        ],
        "navy_shorts",
        u_segs=26,
    )

    calf = make_vertical_loft(
        [
            (lx, 0.345, 0.0, 0.064, 0.066, None),
            (lx, 0.265, 0.002, 0.060, 0.062, None),
            (lx, 0.185, 0.004, 0.054, 0.056, None),
        ],
        "skin_warm",
        u_segs=26,
    )

    sock = make_vertical_loft(
        [
            (lx, 0.212, 0.003, 0.058, 0.060, None),
            (lx, 0.155, 0.005, 0.056, 0.058, None),
            (lx, 0.095, 0.008, 0.055, 0.057, None),
        ],
        "sock_white",
        u_segs=26,
    )

    # Cozy rounded pastel canvas sneaker resting cleanly at Y=0
    def deform_shoe(x, y, z, theta, phi):
        # Soft flat sole at bottom (y < -0.025) & cute rounded toe box forward (+Z)
        front = np.maximum(0.0, z / 0.115)
        y = np.where(y < -0.028, -0.028 + (y + 0.028) * 0.35, y)
        y = y - 0.012 * (front ** 2) * np.maximum(0.0, y / 0.05)
        return x, y, z

    shoe_upper = make_sculpted_sphere(
        center=(lx, 0.058, 0.042),
        radii=(0.072, 0.054, 0.116),
        material_name="shoe_blue",
        u_segs=30,
        v_segs=22,
        deform=deform_shoe,
    )
    # Cream rubber sneaker sole & toe bumper resting cleanly at Y = 0.000
    shoe_sole = make_vertical_loft(
        [
            (lx, 0.030, 0.044, 0.075, 0.120, None),
            (lx, 0.015, 0.044, 0.076, 0.122, None),
            (lx, 0.000, 0.044, 0.070, 0.114, None),
        ],
        "shoe_white",
        u_segs=30,
    )

    return [
        NodeSpec(f"leg_{tag}_c", mesh=cuff),
        NodeSpec(f"leg_{tag}_u", mesh=calf),
        NodeSpec(f"leg_{tag}_s", mesh=sock),
        NodeSpec(f"leg_{tag}_t", mesh=shoe_upper),
        NodeSpec(f"leg_{tag}_f", mesh=shoe_sole),
    ]


def build_kid_avatar() -> None:
    print("Sculpting & painting soft storybook Kid Avatar (kid_avatar.glb)...")

    tex_face = make_kid_face_texture()
    tex_kid_eye = make_kid_eye_texture()
    tex_hair = make_kid_hair_texture()
    tex_shirt = make_fabric_texture((122, 188, 238), (146, 206, 248), (98, 166, 218), seed=330, weave=0.4)
    tex_navy = make_fabric_texture((72, 94, 134), (92, 114, 154), (56, 76, 112), seed=332, weave=0.5)
    tex_scarf = make_fabric_texture((234, 96, 90), (248, 120, 112), (206, 74, 70), seed=334, weave=0.35)
    tex_pack_y = make_fabric_texture((246, 202, 102), (254, 218, 126), (226, 178, 82), seed=336, weave=0.55)
    tex_pack_o = make_fabric_texture((238, 148, 92), (248, 168, 114), (214, 126, 72), seed=338, weave=0.55)
    tex_shoe = make_fabric_texture((106, 172, 232), (132, 192, 244), (84, 148, 208), seed=340, weave=0.45)

    materials = [
        MaterialSpec("kid_face", image=tex_face, roughness=0.92),
        MaterialSpec("eye_kid", image=tex_kid_eye, roughness=0.10, metallic=0.0),
        MaterialSpec("skin_warm", base_color=rgb_srgb(254, 226, 202), roughness=0.92),
        MaterialSpec("hair_espresso", image=tex_hair, roughness=0.84),
        MaterialSpec("shirt_sky", image=tex_shirt, roughness=0.90),
        MaterialSpec("shirt_cream", base_color=rgb_srgb(254, 248, 236), roughness=0.90),
        MaterialSpec("navy_shorts", image=tex_navy, roughness=0.92),
        MaterialSpec("gold_btn", base_color=rgb_srgb(245, 200, 84), metallic=0.68, roughness=0.30),
        MaterialSpec("scarf_red", image=tex_scarf, roughness=0.88),
        MaterialSpec("pack_yellow", image=tex_pack_y, roughness=0.90),
        MaterialSpec("pack_orange", image=tex_pack_o, roughness=0.90),
        MaterialSpec("sock_white", base_color=rgb_srgb(252, 249, 242), roughness=0.92),
        MaterialSpec("shoe_blue", image=tex_shoe, roughness=0.88),
        MaterialSpec("shoe_white", base_color=rgb_srgb(252, 249, 243), roughness=0.90),
    ]

    # --- 1. Soft Chibi Head (smooth baby-cheek contour + spherical normal blend = zero muddy face shadows!) ---
    def deform_kid_head(x, y, z, theta, phi):
        # Gentle soft baby-fat cheeks slightly fuller below eye level, dainty rounded chin
        cheek = np.exp(-(((y + 0.065) / 0.14) ** 2))
        x = x * (1.0 + 0.055 * cheek)
        chin = np.maximum(0.0, -y / 0.30)
        x = x * (1.0 - 0.12 * (chin ** 2.3))
        z = z * (1.0 - 0.05 * (chin ** 2.0))
        # Tiny adorable soft nose bump integrated directly into face mesh!
        front = np.maximum(0.0, z / 0.29)
        nose = np.exp(-(((x / 0.032) ** 2) + (((y + 0.056) / 0.026) ** 2))) * (front ** 2.5)
        z = z + 0.020 * nose
        return x, y, z

    head_mesh = make_sculpted_sphere(
        center=(0.0, 1.148, 0.0),
        radii=(0.306, 0.292, 0.290),
        material_name="kid_face",
        u_segs=64,
        v_segs=44,
        deform=deform_kid_head,
        normal_blend=0.72,  # Ghibli/Animal-Crossing super-soft face lighting!
    )

    ear_l = make_sculpted_sphere((-0.298, 1.105, -0.01), (0.048, 0.062, 0.042), "skin_warm", u_segs=20, v_segs=16, normal_blend=0.5)
    ear_r = make_sculpted_sphere((+0.298, 1.105, -0.01), (0.048, 0.062, 0.042), "skin_warm", u_segs=20, v_segs=16, normal_blend=0.5)

    hair_cap = build_kid_hair_cap()
    kid_eye_l = build_kid_eye_dome(-1.0, "eye_kid")
    kid_eye_r = build_kid_eye_dome(+1.0, "eye_kid")

    # Cute gracefully curving soft ahoge lock anchored smoothly into crown
    ahoge_curve = eval_bezier([
        (0.00, 1.430, -0.01),
        (0.02, 1.505, 0.00),
        (0.075, 1.535, 0.015),
        (0.105, 1.505, 0.025),
    ], n=16)
    ahoge_r = np.linspace(0.022, 0.006, len(ahoge_curve))
    ahoge = make_curve_tube(ahoge_curve, ahoge_r, "hair_espresso", u_segs=14)

    kid_head = NodeSpec(
        "kid_head",
        children=[
            NodeSpec("head_base", mesh=head_mesh),
            NodeSpec("eye_l", mesh=kid_eye_l),
            NodeSpec("eye_r", mesh=kid_eye_r),
            NodeSpec("hair_main", mesh=hair_cap),
            NodeSpec("ahoge", mesh=ahoge),
            NodeSpec("ear_l", mesh=ear_l),
            NodeSpec("ear_r", mesh=ear_r),
        ],
    )

    # --- 2. Soft Storybook Torso, Overalls, Young Pioneer Scarf & Pillowy Backpack ---
    torso = make_vertical_loft(
        [
            (0.0, 0.875, 0.0, 0.145, 0.132, None),
            (0.0, 0.820, 0.0, 0.192, 0.165, None),
            (0.0, 0.720, 0.0, 0.205, 0.175, None),
            (0.0, 0.590, 0.0, 0.215, 0.185, None),
            (0.0, 0.490, 0.0, 0.210, 0.180, None),
        ],
        "shirt_sky",
        u_segs=36,
    )
    # Soft Peter-Pan cream collar
    collar = make_torus((0.0, 0.858, 0.006), 0.138, 0.034, "shirt_cream", u_segs=34, v_segs=14, rot_deg=(8, 0, 0), scale_xyz=(1.05, 0.65, 1.05))

    # Cozy soft rounded navy shorts & overalls bib
    shorts = make_sculpted_sphere((0.0, 0.455, 0.0), (0.228, 0.175, 0.198), "navy_shorts", u_segs=40, v_segs=28, normal_blend=0.35)
    bib = make_superellipsoid((0.0, 0.635, 0.142), (0.118, 0.105, 0.056), "navy_shorts", 0.55, 0.55, 28, 20)
    # Soft overall straps draping cleanly over shoulders
    strap_l = make_curve_tube(
        eval_bezier([(-0.088, 0.72, 0.158), (-0.108, 0.865, 0.06), (-0.098, 0.855, -0.07), (-0.092, 0.62, -0.15)], 18),
        np.array([[0.022, 0.010]] * 18),
        "navy_shorts",
        u_segs=12,
    )
    strap_r = make_curve_tube(
        eval_bezier([(0.088, 0.72, 0.158), (0.108, 0.865, 0.06), (0.098, 0.855, -0.07), (0.092, 0.62, -0.15)], 18),
        np.array([[0.022, 0.010]] * 18),
        "navy_shorts",
        u_segs=12,
    )
    btn_l = make_sculpted_sphere((-0.086, 0.708, 0.196), (0.022, 0.022, 0.014), "gold_btn", 18, 12)
    btn_r = make_sculpted_sphere((+0.086, 0.708, 0.196), (0.022, 0.022, 0.014), "gold_btn", 18, 12)

    # Soft draped Young Pioneer coral-red scarf
    scarf_neck = make_torus((0.0, 0.842, 0.010), 0.156, 0.027, "scarf_red", u_segs=34, v_segs=14, rot_deg=(12, 0, 0))
    scarf_knot = make_sculpted_sphere((0.0, 0.802, 0.172), (0.036, 0.034, 0.028), "scarf_red", 20, 14)
    scarf_tail_l = make_curve_tube(
        eval_bezier([(-0.010, 0.785, 0.184), (-0.032, 0.700, 0.204), (-0.048, 0.615, 0.208)], 14),
        np.stack([np.linspace(0.024, 0.015, 14), np.linspace(0.012, 0.008, 14)], axis=-1),
        "scarf_red",
        u_segs=12,
    )
    scarf_tail_r = make_curve_tube(
        eval_bezier([(0.010, 0.785, 0.184), (0.032, 0.700, 0.204), (0.048, 0.615, 0.208)], 14),
        np.stack([np.linspace(0.024, 0.015, 14), np.linspace(0.012, 0.008, 14)], axis=-1),
        "scarf_red",
        u_segs=12,
    )

    # Soft pillowy rounded school backpack (superellipsoid — NO harsh faceted octagon!)
    pack_main = make_superellipsoid((0.0, 0.685, -0.238), (0.162, 0.188, 0.092), "pack_yellow", 0.48, 0.48, 36, 24)
    pack_pocket = make_superellipsoid((0.0, 0.615, -0.312), (0.118, 0.088, 0.044), "pack_orange", 0.52, 0.52, 28, 18)
    pack_flap = make_superellipsoid((0.0, 0.795, -0.246), (0.156, 0.068, 0.095), "pack_orange", 0.55, 0.55, 28, 18)
    pack_handle = make_curve_tube(
        eval_bezier([(-0.048, 0.855, -0.228), (-0.030, 0.915, -0.228), (0.030, 0.915, -0.228), (0.048, 0.855, -0.228)], 14),
        np.full(14, 0.014),
        "pack_orange",
        u_segs=12,
    )

    kid_body = NodeSpec(
        "kid_body",
        children=[
            NodeSpec("body_torso", mesh=torso),
            NodeSpec("body_collar", mesh=collar),
            NodeSpec("body_shorts", mesh=shorts),
            NodeSpec("bib_front", mesh=bib),
            NodeSpec("strap_l", mesh=strap_l),
            NodeSpec("strap_r", mesh=strap_r),
            NodeSpec("btn_l", mesh=btn_l),
            NodeSpec("btn_r", mesh=btn_r),
            NodeSpec("scarf_neck", mesh=scarf_neck),
            NodeSpec("scarf_knot", mesh=scarf_knot),
            NodeSpec("scarf_tail_l", mesh=scarf_tail_l),
            NodeSpec("scarf_tail_r", mesh=scarf_tail_r),
            NodeSpec("pack_main", mesh=pack_main),
            NodeSpec("pack_pocket", mesh=pack_pocket),
            NodeSpec("pack_flap", mesh=pack_flap),
            NodeSpec("pack_handle", mesh=pack_handle),
        ],
    )

    # --- 3. Organic Arms & Legs ---
    sl_l, ar_l, hd_l = build_kid_arm(-1.0)
    sl_r, ar_r, hd_r = build_kid_arm(+1.0)
    kid_arm_l = NodeSpec("kid_arm_l", children=[NodeSpec("arm_l_sleeve", mesh=sl_l), NodeSpec("arm_l_lower", mesh=ar_l), NodeSpec("arm_l_hand", mesh=hd_l)])
    kid_arm_r = NodeSpec("kid_arm_r", children=[NodeSpec("arm_r_sleeve", mesh=sl_r), NodeSpec("arm_r_lower", mesh=ar_r), NodeSpec("arm_r_hand", mesh=hd_r)])

    kid_leg_l = NodeSpec("kid_leg_l", children=build_kid_leg(-1.0))
    kid_leg_r = NodeSpec("kid_leg_r", children=build_kid_leg(+1.0))

    out_path = os.path.join(MODELS_DIR, "kid_avatar.glb")
    write_glb(out_path, [kid_head, kid_body, kid_arm_l, kid_arm_r, kid_leg_l, kid_leg_r], materials)
    print(f"  -> Wrote {out_path} ({os.path.getsize(out_path):,} bytes)")


if __name__ == "__main__":
    build_tabby_cat()
    build_kid_avatar()
    print("Done generating storybook characters!")
