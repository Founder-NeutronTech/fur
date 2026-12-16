# Handoff

Where Fur stands, and what the next session does. Read this first, then AGENTS.md.

## Order of work

Do these in order. Each deploy and each change to live data needs the owner's go-ahead.

1. **UAT with the owner** (plan below). The owner tests the live site by hand from their phone. Walk them through each
   step and record the result in the table. A failure is a defect: find the cause, fix it, run `npm test` and
   `npm run typecheck`, commit, and redeploy once the owner says to.
2. **Clear the UAT data** from the live site ("Clearing test data"). Confirm `SELECT COUNT(*) FROM photos` returns 0.
3. **Switch the copy check to GeM pooling** ("GeM switch" below). It must come after step 2: GeM changes every photo
   vector, so vectors already stored would no longer compare with new ones.
4. **Post 3–5 demo appeals** with the owner's own or openly licensed photos, never competition photos.
5. **The rest of the submission** ("Still to do for the submission").

## UAT plan

Site: https://fur.neutrontech.ai. Use a phone. The first visit to `/post` downloads about 8 MB for the photo check.
The clinic console and review queue are linked from every page's footer.

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 1 | Home page | Hero, three stats, "No open appeals yet" (or open appeals), four "How it works" steps. Nothing wider than the screen. | |
| 2 | `/post`: add 1–3 photos of an animal | Each photo shimmers, then shows "Good photo" or a tip (for example "Too far: fill the frame"). The best becomes "Cover"; "Make cover" changes it. Remove (×) works. | |
| 3 | Next: name, species, one sentence, your name, a demo clinic, two bill items | Total adds up. Errors are clear if a field is missing (try a story under 20 characters). | |
| 4 | Next: check and post | Preview card, "Before it goes live" steps, the Turnstile check, then "Post the appeal". | |
| 5 | Post | "Sent to Demo Vet Clinic, …" with "checked against N photos". | |
| 6 | Open the appeal before the clinic confirms | Notice "Waiting for … to confirm the bill"; the bill items are shown but cannot be paid. | |
| 7 | Footer → Clinic console, same clinic → Confirm the bill | The appeal moves to "Your patients" as Raising, and appears on the home page with a Verified chip. | |
| 8 | Appeal page: tap an item, tick the RM2 tip, pay | Button reads "Pay RMx to the clinic"; the thank-you shows, the raised total and item bar move, "Recent gifts" lists it. | |
| 9 | Try a gift larger than what is left (or pay the same item twice) | Refused with how much is left. | |
| 10 | Share, then Story card | Share opens the phone's share sheet (or copies the link, with `&via=` in it). Story card downloads a 1080 × 1920 image with the photo, name, need and clinic. | |
| 11 | Post a second appeal reusing one photo, mirrored or as a screenshot | "Held for review". Its page says it is held and takes no gifts. | |
| 12 | Footer → Review queue | The new photo beside the earlier one, with a "% alike" figure. Approve sends it to the clinic; reject removes it. | |
| 13 | Clinic console → Your patients → Post an update (photo optional), tick "has recovered" | The appeal shows the update in a timeline, the Recovered chip, and stops taking gifts; home counts it under "animals recovered". | |
| 14 | Post 4 appeals within a minute | The 4th is refused: "Too many appeals from this connection". | |
| 15 | Desktop browser, same pages | Two-column appeal page, sticky give card, nothing overlapping. | |

What is expected to fail sometimes, and is not a defect:

- A tightly cropped copy gets through more often than not: the copy check holds 43% of crops and 62% of screenshots
  at the current threshold (notebook, "trade-off" table). Mirror, recolour and recompress are held 97–100% of the time.
- A clinic can mark an animal recovered before its bill is paid. That is the clinic's call.

## State on 2026-12-15

- **Live** at fur.neutrontech.ai, Worker `fur`, last deployed version `77b68fe0-2680-4b7a-a005-762b106aa5a9`.
- **Cloudflare** (account `ee318d1dc5898a5708e09ac77d15c014`): D1 `fur` (`faea3675-1272-48b3-817a-8c07d5799b19`), R2
  `fur-photos`, Turnstile widget "Fur" (site key in `wrangler.jsonc`; the secret exists only as a Worker secret, with
  `IP_SALT`). Rate limits are Worker bindings. The zone injects Cloudflare Web Analytics; the CSP allows it.
- **GitHub**: https://github.com/Founder-NeutronTech/fur, public, MIT.
- **Live database**: migrations applied; the three demo clinics only. No appeals posted on the live site yet.
- **Plan doc**: "Fur: build plan for PetFinder.my AI Fur Good" (Claude Docs), updated with the final numbers.
- **Deadline**: submission Feb 28, 2027 23:59 UTC.

## GeM switch

Goal: hold more screenshotted and cropped copies at the same 0.5% of genuine photos held. A scratch experiment found
GeM pooling (p = 3) ahead of the average pooling shipped now (see "Decisions and findings").

1. In `scripts/build_notebook.py`, give the copy-check vector GeM pooling of the feature map:
   `f.clamp(min=1e-6).pow(3).mean((2, 3)).pow(1/3)`. Keep the coach heads on average pooling, so the coach's validated
   numbers stand. The exported model then pools twice from the same feature map: GeM into the whitening and the
   vector output, average into the score and flag heads.
2. The whitening, the threshold and the trade-off table are refitted on GeM features by the notebook as written.
   Say in the notebook's prose that GeM was chosen over average, max and R-MAC pooling, and show the comparison
   table there, so the choice is in the notebook rather than only in a scratch experiment.
3. Regenerate and run the notebook (README, "Retrain the models"). Then `npm test` and `npm run typecheck`.
4. Accept the switch only if, at 0.5% of genuine photos held, screenshots are held more often than 62.2% and crops no
   less often than 43.4%. If not, keep average pooling and record the result here.
5. Check it in the browser locally: post the same flow as the UAT, including a reused photo that should be held.
6. With the owner's go-ahead, and with the live `photos` table empty: `npm run deploy`.
7. Update the plan doc's copy-check figures and the "Decisions and findings" entry below.

## Still to do for the submission

- [ ] Measure the first photo check on a Malaysian mobile connection, or a throttled phone profile
- [ ] Publish the notebook on Kaggle and attach it under Project Files; check it runs there end to end
- [ ] Writeup of 1,500 words or less: money path, what is simulated, validation, cost per 1,000 users against funds raised
- [ ] Demo video, 3 minutes or less: a rescuer posts, a reused photo is held, a donor pays the clinic, the update arrives
- [ ] Cover image and screenshots for the media gallery
- [ ] Check the Cloudflare prices in the plan doc's cost table against Cloudflare's pricing pages

## Decisions and findings not obvious from the code

- **Whitened vectors.** Raw MobileNet features make every pet photo look alike (median nearest-neighbour similarity
  0.85), so no threshold works. Centring and whitening to 256 dimensions, fitted on pets kept out of both the gallery
  and the test, drops that to 0.35. A scratch experiment (not in the notebook) compared pooling at the same 0.5%
  false-hold rate: GeM pooling held more copies than the average pooling shipped (crops 43.8% vs 43.4%, screenshots
  72.6% vs 62.2%, combined edits 31.2% vs 27.4%); max and R-MAC were worse. The switch is step 3 of the order of work.
- **True repeats.** The two competitions share photos: 39 of 1,000 "new" photos repeat a gallery photo. They are found
  by vector and confirmed by pHash, then left out when setting the threshold.
- **Abuse model.** A linear model on the four raw features held ordinary donors, for example a second gift to a new
  appeal, and lost to fixed rules. Two interaction features fixed it. The donor log is synthetic and documented in the
  notebook; the model is only as good as that simulation.
- **Vector encoding.** Each vector is scaled so its largest component is 127 before int8. Scaling by 127 alone left
  whitened components at about ±8 and too coarse.
- **Gifts claim the bill first,** with a conditional UPDATE, so two gifts at once cannot overshoot it.

## Known gaps

- Vectors are computed on the phone; the server cannot check them, so a determined cheat could send fake ones.
- `/clinic` and `/review` have no sign-in (labelled on the page). Real clinics need sign-in before real money.
- Payments are simulated: no gateway is connected.
- Tested in Chromium only, not Safari or iOS.

## Clearing test data (live)

Ask the owner first. Photos in R2 are keyed in D1, so list the keys before deleting the rows:

```sh
npx wrangler d1 execute fur --remote --command "SELECT r2_key FROM photos UNION SELECT r2_key FROM updates WHERE r2_key IS NOT NULL"
# delete each key: npx wrangler r2 object delete fur-photos/<key> --remote
npx wrangler d1 execute fur --remote --command "DELETE FROM gifts; DELETE FROM updates; DELETE FROM photos; DELETE FROM appeals"
```

The clinics table stays.

## Where things are

| What | Where |
| --- | --- |
| Notebook cells (edit here, not in the notebook) | `scripts/build_notebook.py` |
| Model files the site ships | `public/models/` |
| Shared limits and checks (browser and Worker) | `public/js/rules.js` |
| API, copy check, abuse score | `worker/index.ts` |
| Competition data (never committed) | `data/` |
| Local dev | `npm run db:migrate:local && npm run dev` → http://127.0.0.1:8787 |
| Deploy (owner's go-ahead first) | `npm run deploy` |
