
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
import re

# ==========================================
# SYNORA CONFIGURATION
# ==========================================

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = Flask(__name__)
CORS(app)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
ADMIN_KEY = os.getenv("TIMETABLE_ADMIN_KEY")

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY")

# ==========================================
# GEMINI AI
# ==========================================

client = None

if GEMINI_API_KEY:
    try:
        client = genai.Client(api_key=GEMINI_API_KEY)
        print("Gemini AI initialized.", flush=True)
    except Exception:
        print("Gemini initialization failed.", flush=True)
        traceback.print_exc()
else:
    print("Gemini API key is missing.", flush=True)


# ==========================================
# SUPABASE
# ==========================================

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
    print("Supabase credentials are missing.", flush=True)


# ==========================================
# SQLITE TIMETABLE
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
# COMMON HELPERS
# ==========================================

def get_json():
    return request.get_json(silent=True) or {}


def get_access_token():
    header = request.headers.get("Authorization", "")

    if not header.startswith("Bearer "):
        return None

    return header.split(" ", 1)[1].strip()


def get_authenticated_user():

    if supabase is None:
        return None, "Supabase is not configured."

    token = get_access_token()

    if not token:
        return None, "Authentication token is missing."

    try:
        result = supabase.auth.get_user(token)

        if not result.user:
            return None, "Invalid session."

        return result.user, None

    except Exception:
        return None, "Your session is invalid or expired."


def get_user_profile(user_id):

    result = (
        supabase.table("profiles")
        .select("*")
        .eq("id", str(user_id))
        .maybe_single()
        .execute()
    )

    return result.data


def format_profile(profile):

    return {
        "id": profile.get("id"),
        "username": profile.get("username"),
        "name": profile.get("full_name"),
        "role": profile.get("role", "student"),
        "admissionNumber": profile.get("admission_number"),
        "class_name": profile.get("class_name"),
        "section": profile.get("section"),
        "roll_number": profile.get("roll_number"),
        "house": profile.get("house")
    }


def username_to_internal_email(username):
    # Internal identity only. Students log in using their username.
    return f"{username.lower()}@users.synora.invalid"


# ==========================================
# SERVER HEALTH
# ==========================================

@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "message": "SYNORA Backend is running!",
        "status": "online"
    })


# ==========================================
# SUPABASE HEALTH
# ==========================================

@app.route("/api/supabase-health", methods=["GET"])
def supabase_health():

    if supabase is None:
        return jsonify({
            "status": "not_connected",
            "message": "Supabase credentials are missing."
        }), 503

    try:
        supabase.table("profiles").select("id").limit(1).execute()

        return jsonify({
            "status": "connected",
            "message": "SYNORA is successfully connected to Supabase!"
        }), 200

    except Exception:
        traceback.print_exc()

        return jsonify({
            "status": "error",
            "message": "Supabase connection test failed."
        }), 503


# ==========================================
# AUTHENTICATION - REGISTER
# ==========================================

@app.route("/api/auth/register", methods=["POST"])
def register():

    if supabase is None:
        return jsonify({
            "error": "Supabase is not configured."
        }), 503

    data = get_json()

    name = str(data.get("name", "")).strip()
    username = str(data.get("username", "")).strip().lower()
    password = str(data.get("password", ""))

    admission_number = str(
        data.get("admissionNumber", "")
    ).strip()

    class_name = str(data.get("class", "")).strip()
    section = str(data.get("section", "")).strip()
    roll_number = str(data.get("rollNumber", "")).strip()
    house = str(data.get("house", "")).strip()

    if not all([
        name,
        username,
        password,
        admission_number,
        class_name,
        section,
        roll_number,
        house
    ]):
        return jsonify({
            "error": "Please complete all required fields."
        }), 400

    if len(username) < 3 or len(username) > 30:
        return jsonify({
            "error": "Username must contain 3 to 30 characters."
        }), 400

    if not re.fullmatch(r"[a-z0-9_]+", username):
        return jsonify({
            "error": "Username can contain letters, numbers and underscores only."
        }), 400

    if len(password) < 8:
        return jsonify({
            "error": "Password must contain at least 8 characters."
        }), 400

    allowed_houses = [
        "Saket",
        "Nalanda",
        "Vikramshila",
        "Takshashila"
    ]

    if house not in allowed_houses:
        return jsonify({
            "error": "Please select a valid school house."
        }), 400

    internal_email = username_to_internal_email(username)
    auth_user_id = None

    try:

        # Check duplicate username
        existing_username = (
            supabase.table("profiles")
            .select("id")
            .eq("username", username)
            .limit(1)
            .execute()
        )

        if existing_username.data:
            return jsonify({
                "error": "This username is already taken."
            }), 409

        # Check duplicate admission number
        existing_admission = (
            supabase.table("profiles")
            .select("id")
            .eq("admission_number", admission_number)
            .limit(1)
            .execute()
        )

        if existing_admission.data:
            return jsonify({
                "error": "This admission number is already registered."
            }), 409

        # Create Supabase Auth user
        auth_result = supabase.auth.admin.create_user({
            "email": internal_email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {
                "username": username,
                "full_name": name
            }
        })

        auth_user = auth_result.user

        if not auth_user:
            return jsonify({
                "error": "Account could not be created."
            }), 400

        auth_user_id = str(auth_user.id)

        # Public registration always creates a student
        profile_data = {
            "id": auth_user_id,
            "username": username,
            "full_name": name,
            "role": "student",
            "admission_number": admission_number,
            "class_name": class_name,
            "section": section,
            "roll_number": roll_number,
            "house": house
        }

        saved = (
            supabase.table("profiles")
            .insert(profile_data)
            .execute()
        )

        if not saved.data:
            raise Exception("Student profile could not be saved.")

        # Sign in after account creation
        login_result = supabase.auth.sign_in_with_password({
            "email": internal_email,
            "password": password
        })

        if not login_result.session:
            raise Exception("Login session could not be created.")

        return jsonify({
            "success": True,
            "message": "Registration successful!",
            "access_token": login_result.session.access_token,
            "profile": format_profile(saved.data[0])
        }), 201

    except Exception as error:

        print("Registration error:", str(error), flush=True)
        traceback.print_exc()

        # Remove newly created Auth user if profile creation failed
        if auth_user_id:
            try:
                profile_check = (
                    supabase.table("profiles")
                    .select("id")
                    .eq("id", auth_user_id)
                    .maybe_single()
                    .execute()
                )

                if not profile_check.data:
                    supabase.auth.admin.delete_user(auth_user_id)

            except Exception:
                print("Auth cleanup failed.", flush=True)
                traceback.print_exc()

        error_text = str(error).lower()

        if "already" in error_text or "duplicate" in error_text:
            return jsonify({
                "error": "This username may already be registered."
            }), 409

        return jsonify({
            "error": "Registration failed. Please check your details and try again."
        }), 400


# ==========================================
# AUTHENTICATION - LOGIN
# ==========================================

@app.route("/api/auth/login", methods=["POST"])
def login():

    if supabase is None:
        return jsonify({
            "error": "Supabase is not configured."
        }), 503

    data = get_json()

    username = str(data.get("username", "")).strip().lower()
    password = str(data.get("password", ""))

    if not username or not password:
        return jsonify({
            "error": "Username and password are required."
        }), 400

    if not re.fullmatch(r"[a-z0-9_]{3,30}", username):
        return jsonify({
            "error": "Invalid username or password."
        }), 401

    try:

        result = supabase.auth.sign_in_with_password({
            "email": username_to_internal_email(username),
            "password": password
        })

        if not result.user or not result.session:
            return jsonify({
                "error": "Login failed."
            }), 401

        profile = get_user_profile(result.user.id)

        if not profile:
            return jsonify({
                "error": "Student profile not found."
            }), 403

        return jsonify({
            "success": True,
            "message": "Login successful!",
            "access_token": result.session.access_token,
            "profile": format_profile(profile)
        }), 200

    except Exception:
        print("Login failed.", flush=True)

        return jsonify({
            "error": "Incorrect username or password."
        }), 401


# ==========================================
# AUTHENTICATION - CURRENT USER
# ==========================================

@app.route("/api/auth/me", methods=["GET"])
def auth_me():

    user, error = get_authenticated_user()

    if error:
        return jsonify({
            "error": error
        }), 401

    try:

        profile = get_user_profile(user.id)

        if not profile:
            return jsonify({
                "error": "Profile not found."
            }), 404

        return jsonify({
            "success": True,
            "profile": format_profile(profile)
        }), 200

    except Exception:
        traceback.print_exc()

        return jsonify({
            "error": "Could not load your profile."
        }), 500


# ==========================================
# AUTHENTICATION - LOGOUT
# ==========================================

@app.route("/api/auth/logout", methods=["POST"])
def auth_logout():

    user, error = get_authenticated_user()

    if error:
        return jsonify({
            "error": error
        }), 401

    # The frontend clears its stored session token.
    # Access tokens remain valid until expiry unless separately revoked.
    return jsonify({
        "success": True,
        "message": "Logout request accepted."
    }), 200


# ==========================================
# GET TIMETABLE
# ==========================================

@app.route("/api/timetable", methods=["GET"])
def get_timetable():

    try:

        with sqlite3.connect(DB_PATH) as conn:
            row = conn.execute(
                "SELECT data FROM timetable WHERE id = 1"
            ).fetchone()

        if row is None:
            return jsonify({
                "timetable": None
            })

        return jsonify({
            "timetable": json.loads(row[0])
        })

    except Exception:
        traceback.print_exc()

        return jsonify({
            "error": "Could not load timetable."
        }), 500


# ==========================================
# SAVE TIMETABLE - TEMPORARY ADMIN KEY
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

    data = get_json()

    timetable_data = data.get("timetable", data)

    if not isinstance(timetable_data, (dict, list)):
        return jsonify({
            "error": "Invalid timetable data."
        }), 400

    try:

        with sqlite3.connect(DB_PATH) as conn:
            conn.execute("""
                INSERT INTO timetable (id, data)
                VALUES (1, ?)
                ON CONFLICT(id)
                DO UPDATE SET data = excluded.data
            """, (json.dumps(timetable_data),))

        return jsonify({
            "success": True,
            "message": "Timetable saved successfully."
        }), 200

    except Exception:
        traceback.print_exc()

        return jsonify({
            "error": "Could not save timetable."
        }), 500


# ==========================================
# SYNORA AI CHATBOT
# ==========================================

@app.route("/chat", methods=["POST"])
def chat():

    if client is None:
        return jsonify({
            "reply": "SYNORA AI is not configured right now."
        }), 503

    try:

        data = get_json()
        question = str(data.get("message", "")).strip()

        if not question:
            return jsonify({
                "reply": "Please enter a question."
            }), 400

        if len(question) > 5000:
            return jsonify({
                "reply": "Your message is too long."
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
        }), 200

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
