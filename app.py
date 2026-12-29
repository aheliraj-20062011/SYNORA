
from flask import Flask, request, jsonify
from flask_cors import CORS
from google import genai
from dotenv import load_dotenv
from pathlib import Path
import os
import sqlite3
import json
import traceback
import hmac

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = Flask(__name__)
CORS(app)

api_key = os.getenv("GEMINI_API_KEY")
ADMIN_KEY = os.getenv("TIMETABLE_ADMIN_KEY")

if not api_key:
    raise ValueError("GEMINI_API_KEY is missing. Check your .env file.")

client = genai.Client(api_key=api_key)

DB_PATH = BASE_DIR / "timetable.db"


# Create database automatically
def init_database():
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS timetable (
                id INTEGER PRIMARY KEY,
                data TEXT NOT NULL
            )
        """)

init_database()


# Get timetable
@app.route("/api/timetable", methods=["GET"])
def get_timetable():
    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute(
            "SELECT data FROM timetable WHERE id = 1"
        ).fetchone()

    if row is None:
        return jsonify({"timetable": None})

    return jsonify({"timetable": json.loads(row[0])})


# Save timetable (Admin only)
@app.route("/api/timetable", methods=["PUT"])
def save_timetable():
    if not ADMIN_KEY:
        return jsonify({"error": "Admin key is not configured."}), 503

    supplied_key = request.headers.get("X-Admin-Key", "")

    if not hmac.compare_digest(supplied_key, ADMIN_KEY):
        return jsonify({"error": "Admin verification failed."}), 403

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"error": "Invalid timetable data."}), 400

    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""
            INSERT INTO timetable (id, data)
            VALUES (1, ?)
            ON CONFLICT(id) DO UPDATE SET data = excluded.data
        """, (json.dumps(data),))

    return jsonify({"message": "Timetable saved successfully."})


# Existing SYNORA AI
@app.route("/chat", methods=["POST"])
def chat():
    print("CHAT REQUEST RECEIVED", flush=True)

    try:
        data = request.get_json(silent=True) or {}
        question = data.get("message", "").strip()

        if not question:
            return jsonify({"reply": "Please enter a question."}), 400

        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=(
                "You are SYNORA AI, a helpful school information assistant. "
                "Give clear, friendly and student-friendly answers. "
                "Do not invent school announcements, events or records. "
                "If you do not know something, say so.\n\n"
                f"Student question: {question}"
            )
        )

        return jsonify({
            "reply": response.text or "I could not generate a response."
        })

    except Exception:
        traceback.print_exc()
        return jsonify({
            "reply": "Sorry, SYNORA AI could not connect to Gemini."
        }), 500


if __name__ == "__main__":
    print("Starting SYNORA server...", flush=True)
  import os

if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False
    )
