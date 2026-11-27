# Isolated performance project

Work only in `D:/tlw-240fps-20261128`. Never edit `D:/tlw-v3`, `D:/tlw-wt/finish`, or the old `D:/tlw-240fps-20261127` copy.

Read `OPTIMIZATION_GOAL.md`. The new baseline includes the latest game content and bundled audio. Old optimization experiments are references only. Preserve visuals, gameplay, controls and camera behavior.

One benchmark agent owns GPU runs. Wait for the root's source freeze and CPU-idle announcement. Other agents stage/read while native measurements run. Communicate durable task receipts through `loop/optimization-20261128/` because direct messages may be unreadable.

Use the current configured model and the user's current selection; no historic forced model requirement applies.
