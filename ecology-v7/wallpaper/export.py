"""Blender background export: indexed positions, normals, linear RGB and motion group."""
import bpy
import numpy as np
import json
from pathlib import Path

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from habitat import underwater
from river_fish import SPECIES, fish
import os, hashlib

here = Path(__file__).resolve().parent
out = Path(os.environ.get('RIVER_ART_OUT',here/'.build'))
measurements = (here/'art_refs/measurements.json').read_bytes()
plates = json.loads(measurements)
if set(plates)!=set(SPECIES):
    raise ValueError('A1: need all eleven named side plates')
scene = bpy.context.scene
vertices, indices, names = [], [], []
offset = 0

def rgb(mat):
    for node in mat.node_tree.nodes:
        if node.type == 'VALTORGB':
            return np.array(node.color_ramp.evaluate(.55)[:3])
    for node in mat.node_tree.nodes:
        if node.type == 'BSDF_PRINCIPLED':
            return np.array(node.inputs['Base Color'].default_value[:3])
    return np.array([1., .84, .43])

def array(seq, field, dtype, width):
    a = np.empty(len(seq)*width, dtype)
    seq.foreach_get(field, a)
    return a.reshape(-1,width)

def add(obj, kind):
    global offset
    m = obj.data
    p = array(m.vertices,'co',np.float32,3)
    n = array(m.vertices,'normal',np.float32,3)
    t = np.array(obj.matrix_world)
    p = p @ t[:3,:3].T + t[:3,3]
    n = n @ np.linalg.inv(t[:3,:3])
    m.calc_loop_triangles()
    tris = array(m.loop_triangles,'vertices',np.int32,3)
    slots = array(m.loop_triangles,'material_index',np.int32,1).ravel()
    for i,mat in enumerate(m.materials):
        ids, ix = np.unique(tris[slots==i].ravel(),return_inverse=True)
        color = np.tile(rgb(mat),(len(ids),1))
        vertices.append(np.column_stack([p[ids],n[ids],color,np.full(len(ids),kind)]))
        indices.append(ix.ravel()+offset)
        offset += len(ids)
    names.append(obj.name)

for obj in scene.objects:
    if obj.type != 'MESH' or obj.hide_render or ' skin' in obj.name:
        continue
    if obj.name.startswith(('Water','Side haze','Suspended','Forest fringe','Canopy','Flood forest')):
        continue  # procedural volume and surface replace Cycles proxies; camera underwater
    add(obj, 1 if obj.name.startswith('Floating') else 2 if obj.name=='Drifting flecks'
        else 0)
habitat, ix = underwater()
vertices.append(habitat)
indices.append(ix + offset)
offset += len(habitat)
names.extend(['Submerged buttress roots','Seasonal grass beds','Leaf litter','Suspended sediment','Moina patches'])
bank = sum(map(len,indices))
landmarks = {}
stride = None
for species in SPECIES:
    mesh,ix,marks = fish(species,plates[species],offset)
    if stride is not None and len(ix)!=stride:
        raise ValueError((species,'unequal index budget'))
    stride = len(ix)
    vertices.append(mesh)
    indices.append(ix+offset)
    landmarks[species]=marks
    names.append(species+' skin')
    offset += len(mesh)
np.vstack(vertices).astype('<f4').tofile(out/'river.vtx')
np.concatenate(indices).astype('<u4').tofile(out/'river.idx')
info = dict(objects=names,bank=bank,fish=stride,variants=len(SPECIES),vertices=offset,
            species=SPECIES,landmarks=landmarks,measurementsSHA256=hashlib.sha256(measurements).hexdigest(),
            lifeStage='Reference phenotype scaled for smaller stages; not measured juvenile colours.',
            camera=scene.camera.name,angle=scene.camera.data.angle,eye=list(scene.camera.location))
print('River export:',bank,stride,offset,SPECIES)
(out/'river.json').write_text(json.dumps(info,indent=2))
