# Wingman
Hackathon project for 1soul Agent Integration (primary), Modal General and Matchmaker Agent (secondary).

Wingman turns an existing match and opted-in friends into a compatible double-date or group experience. Four independent personal agents negotiate activity, budget and availability. Layover reuses the engine for users visiting the same city with overlapping windows.

## Quick start for developers
- Backend: branch `backend-engine`; read `AGENTS.md`, `CONTRACT.md`, `backend/AGENTS.md`.
- Frontend: branch `frontend-product`; read `AGENTS.md`, `CONTRACT.md`, `frontend/AGENTS.md`.
- Both: work exclusively in your directory, push frequently, integrate into main via PRs.
- Backend: Python/FastAPI/Pydantic/Anthropic/Modal. Frontend: Next.js/TypeScript/Tailwind.
- Develop independently with synthetic adult profiles and labelled fixture mode. Never commit API keys.
- Booking sandbox must be labelled; no booking without every participant's approval of the exact plan version.

## Demo
Find a group, evaluate activity candidates on Modal, show four Claude agents negotiating, receive four approvals, book in sandbox and show Layover using overlapping travel dates. Replan if time permits.

## Integration
Frontend reads NEXT_PUBLIC_API_URL (default http://localhost:8000). Backend allows local frontend origin http://localhost:3000. See CONTRACT.md. Real provider access is not assumed.
