---
topics: [module-delivery]
issue: 'https://github.com/jfusco/lattice/issues/3'
issues: ['https://github.com/jfusco/lattice/issues/3']
---

# Git and wiki delivery

Lattice uses the sibling repositories' scoped Conventional Commit and pull request checks alongside its existing builder suite. Husky enforces commit messages locally. GitHub checks the pull request title, body and commits on updates.

The pre-push hook clears Git's repository-local environment before running the builder tests. The tests create disposable repositories, and a push from a linked worktree otherwise gives those Git processes the worktree's index and repository.

The first hosted wiki writer run used the existing repository secret and opened a reviewable update after the foundation merge. [Workflow run](https://github.com/JFusco/lattice/actions/runs/47140765964)
