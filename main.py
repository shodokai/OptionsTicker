import os
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
import psycopg

app = FastAPI(title="OptionsTicker")


def check_database() -> str:
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        return "not_configured"
    try:
        with psycopg.connect(database_url, connect_timeout=3) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1;")
                cur.fetchone()
        return "connected"
    except Exception as exc:
        return f"error: {exc}"


@app.get("/", response_class=HTMLResponse)
def home():
    db_status = check_database()
    return f"""
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>OptionsTicker</title>
        <style>
          body {{
            font-family: system-ui, -apple-system, sans-serif;
            max-width: 640px;
            margin: 4rem auto;
            padding: 0 1.5rem;
            background: #0f172a;
            color: #e2e8f0;
          }}
          .card {{
            background: #1e293b;
            border: 1px solid #334155;
            border-radius: 12px;
            padding: 1.5rem;
          }}
          code {{
            background: #0f172a;
            padding: 0.2rem 0.4rem;
            border-radius: 4px;
          }}
        </style>
      </head>
      <body>
        <div class="card">
          <h1>OptionsTicker</h1>
          <p>Remote service is running.</p>
          <p>Database status: <code>{db_status}</code></p>
          <p>Health endpoint: <a href="/health" style="color:#38bdf8;">/health</a></p>
        </div>
      </body>
    </html>
    """


@app.get("/health")
def health():
    db_status = check_database()
    return {
        "status": "ok",
        "database": db_status,
    }
