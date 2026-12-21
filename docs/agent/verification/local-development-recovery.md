# Local development recovery

This archival branch preserves MacBook development history as Git commits. Its first parent is the GitHub main branch at capture. Additional parents retain the historical work on its original bases. The only change to the current product tree is this inventory. Fetch the PR head or its named branch before using the object IDs below. A GitHub squash merge or rebase merge alone will not retain the side-parent history. Keep the archive branch or use a merge commit to retain the objects.

## Worktree snapshots

Use `git show <archived-commit>` to inspect a snapshot, or `git worktree add --detach <new-directory> <archived-commit>` to recover its files. Each snapshot has the original checkout as its parent, or its publication-safe equivalent.

| Worktree | Original base | Archived snapshot |
| --- | --- | --- |
| 2cce | `642bcf77ee7f0cc5bec85dd7ec6d9b4eb411c07e` | `86925f895b0b543b0f79fdb5c5a4089ea9e5bb3b` |
| 4b7b | `e3d0afa164fcacc243bd394121c40b0370821217` | `befbacf1beea53f690c806634abd7bb370055e02` |
| community-memory-isolation | `fcd43138fc6e26b39ad7aff97df637adf16badec` | `4ce44935248db668e41234d2fa2ce0b893915738` |
| d96c | `1c8be30728a9335669cffecd326e70ff09e93657` | `9497d77bfeb25e24be574d603b96ab5f0fcf0652` |
| mvp-acceptance-port | `9751b3514c044ad05072387ea0161610d98730d9` | `41e42ac4654ff56c5bc233505aee9512e00baaaa` |
| nori-axiom-observability | `c99a9a900af1cba7ea694a4b90b76dc8f8b8e4d1` | `eb1a8c73ba594dff8ba0be0ff8e4900479c4106a` |
| nori-lark-routing | `a4f468ac6fec36e081bfd3b960b7f734920317fd` | `4093563d35334d79ca0fe41f6abb9f159a52f259` |
| nori-m0-foundation | `8e260a640d66cb7d6d323180dfa85aac308a8534` | `7d98c774c28e91701ce06f20d4fa8ee10a9bcfc0` |
| pr1-review-fixes | `4e14596786ce4d26b5c1450b5e2b4638974ffd7c` | `a6be69133f52de456aa08b947967706b8d19a012` |
| trusted-slack-host-access | `79d6b3dbddc25329ca63192a91470bce2a82ce54` | `fb8fed4ebfa5528d11015672ba787c8227835603` |

The M0 SDK evaluation used OpenClaw at `9fb5cdc30`. The PR1 review copy shared another checkout’s Git metadata. Its on-disk upstream sources matched the older parent gitlink. Dependency links on the original machine are recorded in the private local backup.

## Stashes

These are stash-shaped commits with their index and, where present, untracked-file parents. Inspect with `git stash show --include-untracked --stat <archived-commit>`. To recreate the original order in a separate clone, run `git stash store -m "<label>" <archived-commit>` for entries 7 through 0. Apply individual stashes on their original base in a disposable checkout.

| Original entry | Label | Archived stash |
| --- | --- | --- |
| 0 | On main: main before PR 245 status reconciliation cleanup | `c8422846fecfd930292120de32d1a6d8af990736` |
| 1 | On main: Safety snapshot before reconciling Branding and Slack monitoring | `4756947cecb0d7aa19524c844fda28d8198888c1` |
| 2 | On main: preserve complete shared checkout before reconciling with merged PR 130 | `bb66bc7af6df70f153452efee6a729482bc9e726` |
| 3 | On codex/task-continuation-controls: pr94-cleanup-preserve-all-20261117 | `0517cc2dad37aa5c9b15e0feb2922f88a81def81` |
| 4 | On codex/community-runtime-limits: continuation-development-preserve-existing-docs-20261116 | `251fd2c6c22aea4979c5b05450b88d4e0ba922b4` |
| 5 | On tempest/m2-native-continuation: continuation-live-evidence-before-fix | `9ed4d70843e8be73d6ee853ffaca352fc2576a8b` |
| 6 | On tempest/nori-job-matching: Recovery backup before job-matching rebase 2026-11-09: superseded development copies | `d332ac8cb12e3b268a1a0de36661b2ec627d956a` |
| 7 | On tempest/test-feature-stack: backup: local test workspace before main sync after PR18 | `aa53a0ac6b82ed47b244e6e0d69c8471d2590505` |

## Local commits

Includes the otherwise unreferenced ancestors needed by the historical stash bases. Resolve original IDs through the table when checking out an archived commit.

| Original | Archived | Subject |
| --- | --- | --- |
| `9ea14857fb3f` | `9ea14857fb3f9a2b07da9619120aa42cd69cd1a0` | feat(slack): resolve sender identity from the Slack profile email (D13) |
| `f0e6e5e347a2` | `62300a2b34acf1cdc641ae7ba1d31c5d852212fe` | checkpoint(mvp): expand the public tool slice and its acceptance safeguards |
| `3eb6694e9ec1` | `3eb6694e9ec1bece890181fea812771b0793cf10` | Add Slack user isolation on a shared channel core |
| `3783ebf2a21a` | `3783ebf2a21a927650b867371b506353c5b9ee61` | Preserve Slack receipt order and filter unmentioned traffic before API calls |
| `5a2f42915ec1` | `5a2f42915ec15789478ba7d4f5d18142222379cb` | Merge remote-tracking branch 'origin/tempest/router-main' into tempest/test-main-integration |
| `af7e9d1f80b6` | `af7e9d1f80b6129315467e3a1bbd27d35f6e033b` | Merge remote-tracking branch 'origin/tempest/community-discovery' into tempest/test-main-integration |
| `79f9be84ffd9` | `79f9be84ffd9807d8e2b9b8296816cf7bb63d0df` | Merge remote-tracking branch 'origin/tempest/nori-agent-browser' into tempest/test-main-integration |
| `6979456752b2` | `6979456752b22cbaca9d82430b3d99dfdd213a2c` | Merge branch 'tempest/router-main' into tempest/test-feature-stack |
| `41e1407258df` | `41e1407258df7be2ab0ca09836beb40b1cdc9802` | Merge branch 'tempest/community-discovery' into tempest/test-feature-stack |
| `54e7728f337b` | `54e7728f337be62c7cc5ec7e683ea8e93ab8cd9a` | Merge remote-tracking branch 'origin/main' into tempest/test-feature-stack |
| `c9738e895301` | `c9738e8953010f17d24c76fe64076e917a6ac0ad` | Merge remote-tracking branch 'origin/main' into tempest/test-feature-stack |
| `0b0c1050ed70` | `0b0c1050ed70563173088e2b7cb5a664111abb1c` | fix(router): use project-configured Jev credentials |
| `d1623cc94bda` | `d1623cc94bdae300a799ba377eb2641051d58012` | feat(router): reveal saved Jev keys on demand |
| `c99a9a900af1` | `c99a9a900af1cba7ea694a4b90b76dc8f8b8e4d1` | Document Axiom observability and verified Slack alert delivery |
| `e3d0afa164fc` | `e3d0afa164fcacc243bd394121c40b0370821217` | docs: record passing live continuation restart acceptance |
| `a4f468ac6fec` | `a4f468ac6fec36e081bfd3b960b7f734920317fd` | Deliver Nori automation updates to Lark |
| `9851f7c73514` | `9851f7c73514d7c9be73fe25f60a372dc68966af` | Enable sandboxed development in an approved Lark group |
| `62ceb170f540` | `62ceb170f5408c3ab4c8736b252d8fd3eff58d27` | Document Lark development verification and pending acceptance |
| `efe221d28efa` | `efe221d28efadbdca3cf2be9f0c2d460fe5acb93` | Merge main into Lark internal development |
| `200fd729b42c` | `200fd729b42c486df3bf854259fa691b34c171e1` | Use the native Lark development group prompt |
| `8cff055a8ae8` | `8cff055a8ae834a27f8faa33df85c3e127e8f111` | Merge remote-tracking branch 'origin/main' into HEAD |

## Local-only recovery material

The complete original bundle stays with the owner. It preserves all original object IDs. The public history omits machine-specific dependency links and generated Python bytecode. Selected documentation identifiers from live operations are masked in the published copies. Runtime directories, OCI recovery data, environment files and credentials remain on the owner’s machine.
