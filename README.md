# Armstrong

A strength and conditioning training log built around the set. It's a single HTML file: open `index.html` in a browser.

**Today:** a week strip at the top (arrows move a week, tap any day) shows what's planned on upcoming days, as a view-only preview, and what you did on past days, which can still be corrected; a dot marks days you trained. Below it, five big section rows, each showing "x of y done": Everyday stretches, Bike ride (the 30-minute ride with its interval timer), Pre-workout stretches, Main exercises, and Post-workout stretches and recovery. Weekends show Everyday stretches and Bike ride; weekdays with no gym session skip Main exercises. One section is open at a time: tap any row to open it, and finishing one opens the next. The top shows a calorie bar: calories burned so far against an estimate for the whole day if every planned exercise is done (worked out from that day's exercises and your saved body weight), with the number of sections done beside it. Main exercises show the recommended sets, reps and weight and the last two times you did them; one tap logs them as recommended, Edit opens the full set table (weight, reps, good reps left, pain), and Skip records a reason and an optional note. Stretch rows are one line each: tap to check off, with Check all per section. Undo puts anything back exactly as it was.

**Energy:** a body picture split down the middle: the left half fills teal with energy eaten and the right half red with energy burned, on one scale, so a taller red side means a deficit. Eaten and Burned sit on either side, with the balance (deficit or surplus) and what's left to eat against the daily target. A timeline shows both building up, and each part is labelled measured or estimate: resting (from the user's own test, adjusted by 10 kcal per kg once their weight differs), everyday movement (20% of resting unless set), and exercise (counting only what it adds above resting, so nothing is counted twice). Meals come from the Meals page. A Deficit card shows today's deficit so far, today's deficit if the rest of the day goes as planned with its pace in pounds a week, and the week so far (days with meals logged), with pounds as estimates at about 3,500 kcal a pound. Each day starts fresh at midnight. "Show an example" opens the sample preview with made-up figures; nothing in it is saved. The picture stands for the whole body, not where energy is used. The test figures are entered in the app and saved with the user's own data, never in this code. It opens from Today (Energy balance) and from the desktop sidebar.

**Meals:** its own page in the navigation. Pick a day (Monday to Sunday). The top shows calories, protein, carbs and fat eaten against the day's plan. Each of the four meals shows its totals, a tap to mark it eaten, an ingredient table (amount, calories, protein, carbs and fat per ingredient, with a total row) and the steps. The evening meal switches between Home and Out. Sunday prep is at the bottom. All numbers are estimates, added up from the ingredients shown. Meals never count as training or touch calories burned.

**Shopping:** what to buy on the next Sunday, and what's left. Marking a meal eaten uses up its ingredients (an evening out uses none). What's on hand is worked out from saved events, never kept as a running number, so two devices can't both subtract the same meal: a correction sets an amount, a purchase adds to it, and each meal eaten takes its ingredients off, in time order and never below zero. To buy = what the week after the shopping Sunday needs, less what should be left after that Sunday's last meal. Tick an item to record it as bought (with Change for a different pack size). Tap an item in What's left to correct the amount on hand. An unfinished list stays up on Monday and Tuesday. Items you have enough of fold away.

**History:** the days you trained, each exercise's weight over time (tap for a chart and full set history), calories by day and week, and every workout by week, including skipped exercises.

**Settings:** rest times, tracking options, body weight for calorie estimates, a copyable backup, and Bring over data (paste a backup from another copy).

The plan is the Q1 2027 plan, Dec 26 to Mar 31, by date: work-up weeks, full weeks, easy weeks, an away block with no gym, and test days. Weekdays have the five sections; weekends are stretches only. Weights go up only when every set ended with 3 good reps left, by each exercise's step (10 lb on the leg press and hip thrust, 5 lb on the one-leg leg press and calf raises, 2.5 lb or one pin on weight-stack machines). Upper-body work shows as not started yet. Before each quarter, Today reminds you to start planning three weeks ahead, and that the plan is due two weeks ahead. Days logged before Dec 26 keep their original plan.

Where it saves:

| Copy | Saving |
|---|---|
| Claude artifact | Syncs to the viewer's Claude account |
| Cloudflare Worker (below) | One private log shared by every device signed in with the passcode |
| GitHub Pages, or the file opened directly | This browser only |

A sample-data preview shows the analysis without touching real data.

## Cloudflare copy

One Cloudflare Worker serves the app and a small API, with one D1 database as the log. It's installable on iPhone from Safari (Share, then Add to Home Screen) and works offline.

| File | What it does |
|---|---|
| `wrangler.jsonc` | Worker name, the D1 binding, and static files served from the repo |
| `.assetsignore` | Keeps everything but the app's own files private |
| `worker/index.js` | Login, sync API, and the merge rules |
| `migrations/0001_init.sql` | The tables. The Worker also creates them on first use |
| `manifest.webmanifest`, `icons/`, `sw.js` | Home-screen install and offline support |
| `_headers` | Security headers for the app's files |

How it works:

- **Login.** One passcode, stored as the Worker secret `PASSCODE` (never in this repo). Signing in sets a 400-day cookie on that device. Changing the passcode signs every device out. Wrong tries are limited to 5 per network address per 15 minutes, and 20 overall per hour. Without signing in, no data is readable.
- **Saving.** Everything is saved in the browser first, then sent a few seconds later. It's sent again whenever the connection or the database comes back, so nothing is lost without signal or during a database outage.
- **Merging.** Each exercise entry carries the time it last changed, so an older copy never overwrites a newer entry. Entries logged on different devices are all kept.
- **Database use.** A device asks only for what changed since its last sync. A sync with nothing new reads about one row, and one check-off writes about two.

Setup is done by hand in the Cloudflare dashboard: connect this repo to a Worker named `armstrong` (deploy command `npx wrangler deploy`, no build command), then add the secret `PASSCODE`. Use a long passcode, for example four or more random words. To move data in, open the old copy's Settings, tap Copy backup, then use Bring over data in the new one.
