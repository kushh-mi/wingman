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
- Choose **Let agents plan**. Review each agent’s vote by round and approve as all four participants to enable sandbox booking. **Replan** simulates a venue cancellation or withdrawal. Each new version needs four fresh approvals.
- The API supplies scoring metrics, agent mode and synthetic profiles. Local demo settings display **Fixture mode** and **Local scoring**. Portraits and venue images are generated illustrations of the demo inventory.

The frontend keeps the current selection in memory. Reloading starts a new search.
