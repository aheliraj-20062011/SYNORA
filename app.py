
from flask import Flask, request, jsonify
from flask_cors import CORS
from google import genai
from supabase import create_client
from dotenv import load_dotenv
from pathlib import Path
import os
import sqlite3
import json
import traceback
import hmac

# ==========================================
# SYNORA CONFIGURATION
# ==========================================

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = Flask(__name__)
CORS(app)

# ==========================================
# GEMINI AI CONFIGURATION
# ==========================================

api_key = os.getenv("GEMINI_API_KEY")
ADMIN_KEY = os.getenv("TIMETABLE_ADMIN_KEY")

if not api_key:
    raise ValueError("GEMINI_API_KEY is missing.")

client = genai.Client(api_key=api_key)

# ==========================================
# SUPABASE CONFIGURATION
# ==========================================

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY")

supabase = None

if SUPABASE_URL and SUPABASE_SECRET_KEY:
    try:
        supabase = create_client(
            SUPABASE_URL,
            SUPABASE_SECRET_KEY
        )
        print("Supabase client initialized.", flush=True)

    except Exception:
        print("Supabase initialization failed.", flush=True)
        traceback.print_exc()

else:
    print("Supabase credentials are not configured.", flush=True)


# ==========================================
# SQLITE TIMETABLE (TEMPORARY)
# ==========================================

DB_PATH = BASE_DIR / "timetable.db"


def init_database():
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS timetable (
                id INTEGER PRIMARY KEY,
                data TEXT NOT NULL
            )
        """)


init_database()


# ==========================================
# BASIC SERVER HEALTH
# ==========================================

@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "message": "SYNORA Backend is running!",
        "status": "online"
    })


# ==========================================
# SUPABASE CONNECTION TEST
# ==========================================

@app.route("/api/supabase-health", methods=["GET"])
def supabase_health():

    if supabase is None:
        return jsonify({
            "status": "not_connected",
            "message": "Supabase credentials are missing or initialization failed."
        }), 503

    try:
        # Test access to the profiles table
        supabase.table("profiles").select("id").limit(1).execute()

        return jsonify({
            "status": "connected",
            "message": "SYNORA is successfully connected to Supabase!"
        }), 200

    except Exception:
        traceback.print_exc()

        return jsonify({
            "status": "error",
            "message": "Supabase connection test failed. Check backend logs."
        }), 503


# ==========================================
# GET TIMETABLE
# ==========================================

@app.route("/api/timetable", methods=["GET"])
def get_timetable():

    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute(
            "SELECT data FROM timetable WHERE id = 1"
        ).fetchone()

    if row is None:
        return jsonify({"timetable": None})

    return jsonify({
        "timetable": json.loads(row[0])
    })


# ==========================================
# SAVE TIMETABLE (ADMIN ONLY)
# ==========================================

@app.route("/api/timetable", methods=["PUT"])
def save_timetable():

    if not ADMIN_KEY:
        return jsonify({
            "error": "Admin key is not configured."
        }), 503

    supplied_key = request.headers.get("X-Admin-Key", "")

    if not hmac.compare_digest(supplied_key, ADMIN_KEY):
        return jsonify({
            "error": "Admin verification failed."
        }), 403

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "error": "Invalid timetable data."
        }), 400

    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""
            INSERT INTO timetable (id, data)
            VALUES (1, ?)
            ON CONFLICT(id)
            DO UPDATE SET data = excluded.data
        """, (json.dumps(data),))

    return jsonify({
        "message": "Timetable saved successfully."
    })


# ==========================================
# SYNORA AI CHATBOT
# ==========================================

@app.route("/chat", methods=["POST"])
def chat():

    print("CHAT REQUEST RECEIVED", flush=True)

    try:
        data = request.get_json(silent=True) or {}
        question = data.get("message", "").strip()

        if not question:
            return jsonify({
                "reply": "Please enter a question."
            }), 400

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


# ==========================================
# START SERVER
# ==========================================

if __name__ == "__main__":

    print("Starting SYNORA server...", flush=True)

    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False
    )
