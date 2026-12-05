# OptionsTicker

Always-on options ticker, portfolio tracker, and analysis/screener service.

## Local Development

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload
```

## Endpoints

- `GET /` — Status page
- `GET /health` — JSON health and database connectivity check
