# Cast sample assets

Kay Lousberg created the rigged characters, accessories, palettes and animation clips in **KayKit – Character Pack: Adventurers 1.0**. The package contains the selected CC0 1.0 assets for Knight, Mage, Rogue Hooded and Barbarian. KayKit's assets use stylized low-poly proportions. They demonstrate the runtime authoring tools.

[Author repository at the reviewed revision](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47) · [Original license](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/blob/672074b73ba276876a19e8816ecdc5241817ab47/addons/kaykit_character_pack_adventures/LICENSE.txt) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

The reviewed GitHub archive, downloaded from the main branch at this revision, has SHA-256 `e19176d799036452bc783c00dd1036e158c66c5a43b7285ccbfea3466d6f57bf`. Blender 5.0.1 reads the original GLBs, retains eleven named action takes per character, removes unused attachments, and writes FBX and the original palette. Run `blender -b -P Tools/PrepareCast/prepare.py -- path/to/archive.zip` from the repository root. The Unity package includes the prepared assets so building and playing the client need no Blender installation.
