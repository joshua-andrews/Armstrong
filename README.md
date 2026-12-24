# Armstrong

A strength and conditioning training log built around the set. It's a single HTML file: open `index.html` in a browser.

**Train:** set-by-set logging of weight, reps, good reps left and pain (0 to 10), with last session's numbers alongside. Targets use double progression: once every set reaches the top of the rep range, the weight goes up. Ticking a set with empty fields logs the target. Includes rest and hold timers and a summary at the end of each session.

**Overview:** today's session and targets, week compliance, volume and sets against the same point last week, estimated 1-rep max (e1RM) trends, weekly load with an acute:chronic ratio, sets per movement pattern, and recent records.

**Lifts:** every loaded exercise ranked by e1RM and recent change. Each lift has its own page with a chart (e1RM, top set or volume), rep records, a next-session target and full set history.

**History:** a training calendar shaded by volume, and week-by-week sessions you can reopen and edit.

**Program:** the active plan (Routine v1.6, a dated routine in phases: week 1, three blocks, two easy weeks), with an option to train any day's plan today. The earlier weekly split is kept read-only so older workouts keep their labels.

When opened as a Claude artifact, workouts sync to the viewer's Claude account. Elsewhere they save in the browser. Data from the old RepFlow app (gym-tracker) can be imported, and a sample-data preview shows the analysis without touching real data.
