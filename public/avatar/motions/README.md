# Avatar motion assets

- `idle_loop.vrma` comes from [pixiv/ChatVRM](https://github.com/pixiv/ChatVRM) and is used under the repository's MIT license (Copyright 2023 pixiv Inc.).
- `RobotExpressive.glb` comes from the [Three.js RobotExpressive example](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive). The model is by Tomás Laulhé, modified by Don McCurdy, and released under CC0 1.0. Its upstream notice is preserved in `RobotExpressive-LICENSE.md`.

At runtime, the compatible `Wave`, `Yes`, `No`, and `Jump` clips are retargeted onto the normalized VRM humanoid rig. Character-specific gestures without a matching source clip use the local procedural motion controller.
