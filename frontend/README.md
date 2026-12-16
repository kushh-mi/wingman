# Wingman frontend

Run the FastAPI backend on port 8000 using the backend setup guide. The frontend calls the v1 endpoints through a same-origin Next.js rewrite. While the backend PR is open, run the API from a separate checkout of `backend-engine`.

From `frontend/` with Node 22 or 24 and npm:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. To use another API origin, copy `.env.example` to `.env.local`, set `NEXT_PUBLIC_API_URL` to the origin without `/api`, and restart Next.js. Rebuild after changing this value for production.

```sh
npm run typecheck
npm run build
npm start
```

## Demo

- Wingman starts with Maya and Leo in New York. Switch the city, select a different pairing, browse the ranked groups, or expand the group map for all six pair scores.
- Layover shows the travelers’ local time windows and highlights the shared interval. The default pair travels to San Francisco.
- Choose **Let agents plan** to replay the negotiation. With the public-arguments backend, the coordinator shares each proposal, public reason and vote tally between rounds. Select a response to read the argument it cites. Changed votes expand that argument automatically. Pause or select a round to inspect it, or choose **View plan** to skip ahead.
- Approve as all four participants to enable sandbox booking. A confirmed reservation opens four individual sandbox confirmations with downloadable calendar invitations. **Replay negotiation** revisits this version. **Replan** simulates a venue cancellation or withdrawal, clears the confirmations and opens a fresh replay. **Review plan** compares both versions before four fresh approvals.
- The API supplies scoring metrics, agent mode and synthetic profiles. Local demo settings display **Fixture mode** and **Local scoring**. Portraits and venue images are generated illustrations of the demo inventory.

## Personalizing the demo

- **Your interests** edits the first person in the pair. The six suggested interests correspond to venue tags. Custom interests count toward pair overlap. Open **How we scored this group** for the people and interests behind each score.
- **Music** searches the [Apple iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/) without credentials. Choose up to five favorites. Try SZA and Kendrick Lamar with Maya in New York, then check the score breakdown for Leo and Noah. You can also enter names manually or import a Last.fm CSV with an Artist column and one row per play. Headerless artist, album, track, date exports work too. The browser ranks the five most frequent artists. Only artist names go to the matching API.
- **Calendar** reads an exported iCalendar file in the browser. Busy events block overlapping 90-minute activities for that mode. All-day and floating events use the venue’s local time. Layover also lets you change arrival and departure on the demo trip date. For Maya in San Francisco, try extending departure to 10 PM and blocking 6–7 PM. The 7 PM start stays available. Download an iCalendar event after booking. Reimport to refresh calendar data.

Preferences, top artists and blocked slots persist per demo profile in this tab’s session storage. Reloading starts a new search. Restore defaults in each editor to remove overrides.
