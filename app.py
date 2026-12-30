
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
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY")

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

# ==========================================
# SUPABASE ADMIN CLIENT
# Secret key: backend operations only
# ==========================================

supabase_admin = None

if SUPABASE_URL and SUPABASE_SECRET_KEY:
    try:
        supabase_admin = create_client(
            SUPABASE_URL,
            SUPABASE_SECRET_KEY
        )
        print("Supabase admin client initialized.", flush=True)
    except Exception:
        print("Supabase admin initialization failed.", flush=True)
        traceback.print_exc()
else:
    print("Supabase admin credentials are missing.", flush=True)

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

    if supabase_admin is None:
        return None, "Supabase is not configured."

    token = get_access_token()

    if not token:
        return None, "Authentication token is missing."

    try:
        result = supabase_admin.auth.get_user(token)

        if not result.user:
            return None, "Invalid session."

        return result.user, None

    except Exception:
        return None, "Your session is invalid or expired."



def get_user_profile(user_id):

    result = (
        supabase_admin.table("profiles")
        .select("*")
        .eq("id", str(user_id))
        .limit(1)
        .execute()
    )

    if result is None or not result.data:
        return None

    return result.data[0]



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

    if supabase_admin is None:
        return jsonify({
            "status": "not_connected",
            "message": "Supabase credentials are missing."
        }), 503

    try:
        supabase_admin.table("profiles").select("id").limit(1).execute()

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

    if supabase_admin is None:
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
        name, username, password, admission_number,
        class_name, section, roll_number, house
    ]):
        return jsonify({
            "error": "Please complete all required fields."
        }), 400

    if not 3 <= len(username) <= 30:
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

        existing_username = (
            supabase_admin.table("profiles")
            .select("id")
            .eq("username", username)
            .limit(1)
            .execute()
        )

        if existing_username.data:
            return jsonify({
                "error": "This username is already taken."
            }), 409

        existing_admission = (
            supabase_admin.table("profiles")
            .select("id")
            .eq("admission_number", admission_number)
            .limit(1)
            .execute()
        )

        if existing_admission.data:
            return jsonify({
                "error": "This admission number is already registered."
            }), 409

        # Create Auth user using admin client
        auth_result = supabase_admin.auth.admin.create_user({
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
            supabase_admin.table("profiles")
            .insert(profile_data)
            .execute()
        )

        if not saved.data:
            raise Exception("Student profile could not be saved.")

        return jsonify({
            "success": True,
            "message": "Student account created successfully! You can now log in."
        }), 201

    except Exception as error:

        print("Registration error:", str(error), flush=True)
        traceback.print_exc()

        if auth_user_id:
            try:
                supabase_admin.auth.admin.delete_user(auth_user_id)
            except Exception:
                print("Auth cleanup failed.", flush=True)
                traceback.print_exc()

        error_text = str(error).lower()

        if "already" in error_text or "duplicate" in error_text:
            return jsonify({
                "error": "This username or admission number may already be registered."
            }), 409

        return jsonify({
            "error": "Registration failed. Please check your details and try again."
        }), 400
        # ==========================================
# ADMIN REGISTRATION - SECURE SETUP
# ==========================================

@app.route("/api/auth/register-admin", methods=["POST"])
def register_admin():

    if supabase_admin is None:
        return jsonify({"error": "Supabase is not configured."}), 503

    admin_registration_key = os.getenv("ADMIN_REGISTRATION_KEY")

    if not admin_registration_key:
        return jsonify({
            "error": "Admin registration is not configured on the server."
        }), 503

    data = get_json()

    name = str(data.get("name", "")).strip()
    username = str(data.get("username", "")).strip().lower()
    password = str(data.get("password", ""))
    supplied_code = str(data.get("adminCode", ""))

    if not all([name, username, password, supplied_code]):
        return jsonify({"error": "Please complete all required fields."}), 400

    if not 3 <= len(username) <= 30 or not re.fullmatch(r"[a-z0-9_]+", username):
        return jsonify({
            "error": "Username must contain 3–30 letters, numbers or underscores."
        }), 400

    if len(password) < 8:
        return jsonify({
            "error": "Password must contain at least 8 characters."
        }), 400

    if not hmac.compare_digest(supplied_code, admin_registration_key):
        return jsonify({"error": "Invalid Admin Access Code."}), 403

    auth_user_id = None

    try:
        existing = (
            supabase_admin.table("profiles")
            .select("id")
            .eq("username", username)
            .limit(1)
            .execute()
        )

        if existing.data:
            return jsonify({"error": "This username is already taken."}), 409

        auth_result = supabase_admin.auth.admin.create_user({
            "email": username_to_internal_email(username),
            "password": password,
            "email_confirm": True,
            "user_metadata": {
                "username": username,
                "full_name": name
            }
        })

        auth_user = auth_result.user

        if not auth_user:
            return jsonify({"error": "Admin account could not be created."}), 400

        auth_user_id = str(auth_user.id)

        profile_data = {
            "id": auth_user_id,
            "username": username,
            "full_name": name,
            "role": "admin"
        }

        saved = (
            supabase_admin.table("profiles")
            .insert(profile_data)
            .execute()
        )

        if not saved.data:
            raise Exception("Admin profile could not be saved.")

        return jsonify({
            "success": True,
            "message": "Admin account created successfully. You can now log in."
        }), 201

    except Exception:
        traceback.print_exc()

        if auth_user_id:
            try:
                supabase_admin.auth.admin.delete_user(auth_user_id)
            except Exception:
                traceback.print_exc()

        return jsonify({
            "error": "Admin registration failed. Please check the profile table setup."
        }), 400


# ==========================================
# AUTHENTICATION - LOGIN
# Uses a separate Publishable-key client
# ==========================================

@app.route("/api/auth/login", methods=["POST"])
def login():

    if not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY:
        return jsonify({
            "error": "Supabase login is not configured."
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

        # Create a fresh client for this login request.
        # Never sign a student into the admin client.
        login_client = create_client(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
)
        result = login_client.auth.sign_in_with_password({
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

    except Exception as error:

        print("Login failed:", str(error), flush=True)
        traceback.print_exc()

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

    return jsonify({
        "success": True,
        "message": "Logout request accepted."
    }), 200


# ==========================================
# LOST & FOUND - SUPABASE
# ==========================================

@app.route("/api/lost-found", methods=["GET"])
def get_lost_found():

    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        result = (
            supabase_admin.table("lost_found")
            .select("*")
            .order("created_at", desc=True)
            .execute()
        )

        return jsonify({
            "success": True,
            "items": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not load Lost & Found reports."
        }), 500


@app.route("/api/lost-found", methods=["POST"])
def create_lost_found():

    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        data = get_json()

        item_name = str(data.get("item_name", "")).strip()
        description = str(data.get("description", "")).strip()
        item_type = str(data.get("item_type", "")).strip()
        location = str(data.get("location", "")).strip()

        if not item_name or not description:
            return jsonify({
                "error": "Item name and description are required."
            }), 400

        if item_type not in ["Lost", "Found"]:
            return jsonify({"error": "Invalid report type."}), 400

        if len(item_name) > 80 or len(description) > 500:
            return jsonify({"error": "Input is too long."}), 400

        item = {
            "id": None,
            "username": profile["username"],
            "item_name": item_name,
            "description": description,
            "item_type": item_type,
            "location": location or None,
            "status": "Open"
        }

        item.pop("id")

        result = (
            supabase_admin.table("lost_found")
            .insert(item)
            .execute()
        )

        return jsonify({
            "success": True,
            "item": result.data[0]
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not submit your report."
        }), 500

# ==========================================
# UPDATE LOST & FOUND STATUS - ADMIN ONLY
# ==========================================

@app.route("/api/lost-found/<item_id>", methods=["PATCH"])
def update_lost_found(item_id):

    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()
        status = str(data.get("status", "")).strip()

        if status not in ["Open", "Returned"]:
            return jsonify({"error": "Invalid report status."}), 400

        result = (
            supabase_admin.table("lost_found")
            .update({"status": status})
            .eq("id", item_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Report not found."}), 404

        return jsonify({
            "success": True,
            "item": result.data[0]
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not update report."}), 500


# ==========================================
# DELETE LOST & FOUND REPORT - ADMIN ONLY
# ==========================================

@app.route("/api/lost-found/<item_id>", methods=["DELETE"])
def delete_lost_found(item_id):

    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        result = (
            supabase_admin.table("lost_found")
            .delete()
            .eq("id", item_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Report not found."}), 404

        return jsonify({
            "success": True,
            "message": "Report deleted successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not delete report."}), 500

        # ==========================================
# CAMPUS ISSUES - SUPABASE API
# ==========================================

@app.route("/api/campus-issues", methods=["GET"])
def get_campus_issues():
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)
        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        query = supabase_admin.table("campus_issues").select("*")

        # Students see only their own reports; admins see all reports.
        if profile.get("role") != "admin":
            query = query.eq("student_id", user.id)

        result = query.execute()

        return jsonify({
            "success": True,
            "issues": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load campus issues."}), 500


@app.route("/api/campus-issues", methods=["POST"])
def create_campus_issue():
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)
        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        data = get_json()

        title = str(data.get("title", "")).strip()
        category = str(data.get("category", "")).strip()
        description = str(data.get("description", "")).strip()
        is_anonymous = data.get("is_anonymous", False)

        if not title or not category or not description:
            return jsonify({"error": "Please fill in all required fields."}), 400

        if len(title) > 100 or len(description) > 1000:
            return jsonify({"error": "Title or description is too long."}), 400

        if not isinstance(is_anonymous, bool):
            return jsonify({"error": "Invalid anonymous option."}), 400

        student_name = (
            "Anonymous"
            if is_anonymous
            else profile.get("name") or profile.get("full_name") or profile.get("username") or "Student"
        )

        issue = {
            "student_id": user.id,
            "student_name": student_name,
            "category": category,
            "title": title,
            "description": description,
            "is_anonymous": is_anonymous,
            "status": "Pending"
        }

        result = (
            supabase_admin.table("campus_issues")
            .insert(issue)
            .execute()
        )

        return jsonify({
            "success": True,
            "issue": result.data[0]
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not submit campus issue."}), 500


@app.route("/api/campus-issues/<int:issue_id>", methods=["PATCH"])
def update_campus_issue(issue_id):
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        # Never trust the role sent by the browser.
        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()
        status = str(data.get("status", "")).strip()

        if status not in ["Pending", "In Progress", "Resolved"]:
            return jsonify({"error": "Invalid issue status."}), 400

        result = (
            supabase_admin.table("campus_issues")
            .update({"status": status})
            .eq("id", issue_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Issue not found."}), 404

        return jsonify({
            "success": True,
            "issue": result.data[0]
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not update issue status."}), 500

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
# SAVE TIMETABLE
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
