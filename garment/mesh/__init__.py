try:
    from .mesh_generator import GarmentMeshGenerator
    from .pants_generator import PantsMeshGenerator
    from .size_scaling import SizeScaler, SizeScalingError

    __all__ = ["GarmentMeshGenerator", "PantsMeshGenerator", "SizeScaler", "SizeScalingError"]
except ImportError:
    # trimesh may not be installed in Blender's standalone embedded Python runtime
    __all__ = []
