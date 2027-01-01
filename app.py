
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
CORS(
    app,
    resources={
      r"/api/.*": {
            "origins": [
                "http://127.0.0.1:5500",
                "http://localhost:5500",
                "https://aheliraj-20062011.github.io"
            ]
        }
    },
    allow_headers=["Content-Type", "Authorization"],
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    supports_credentials=False
)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
ADMIN_KEY = os.getenv("TIMETABLE_ADMIN_KEY")

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY")
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY")
print("Publishable key loaded:", bool(SUPABASE_PUBLISHABLE_KEY), flush=True)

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
# SUPABASE AUTH CLIENT
# Publishable key: login operations
# ==========================================

supabase_auth = None

if SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY:
    try:
        supabase_auth = create_client(
            SUPABASE_URL,
            SUPABASE_PUBLISHABLE_KEY
        )
        print("Supabase auth client initialized.", flush=True)
    except Exception:
        print("Supabase auth initialization failed.", flush=True)
        traceback.print_exc()
else:
    print("Supabase login credentials are missing.", flush=True)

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
    print("LOGIN ROUTE REACHED!", flush=True)
    print("LOGIN CHECK URL:", bool(SUPABASE_URL), flush=True)
    print("LOGIN CHECK KEY:", bool(SUPABASE_PUBLISHABLE_KEY), flush=True)
    print("LOGIN CHECK AUTH:", bool(supabase_auth), flush=True)

    if not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY or not supabase_auth:
        print("LOGIN CONFIG CHECK FAILED", flush=True)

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
        result = supabase_auth.auth.sign_in_with_password({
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
# STUDENT SUGGESTIONS - SUPABASE API
# Table: student_suggestions
# ==========================================

@app.route("/api/suggestions", methods=["GET"])
def get_suggestions():
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)
        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        query = (
            supabase_admin.table("student_suggestions")
            .select("*")
            .order("created_at", desc=True)
        )

        # Students can see only their own suggestions.
        # Admins can see all suggestions.
        if profile.get("role") != "admin":
            query = query.eq("student_id", str(user.id))

        result = query.execute()

        return jsonify({
            "success": True,
            "suggestions": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load suggestions."}), 500


@app.route("/api/suggestions", methods=["POST"])
def create_suggestion():
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)
        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        data = get_json()

        title = str(data.get("title", "")).strip()
        description = str(data.get("description", "")).strip()
        is_anonymous = data.get("is_anonymous", False)

        if not title or not description:
            return jsonify({
                "error": "Title and description are required."
            }), 400

        if len(title) > 150 or len(description) > 2000:
            return jsonify({
                "error": "Title or description is too long."
            }), 400

        if not isinstance(is_anonymous, bool):
            return jsonify({
                "error": "Invalid anonymous option."
            }), 400

        student_name = (
            "Anonymous"
            if is_anonymous
            else (
                profile.get("name")
                or profile.get("full_name")
                or profile.get("username")
                or "Student"
            )
        )

        suggestion = {
            "student_id": str(user.id),
            "student_name": student_name,
            "title": title,
            "description": description,
            "is_anonymous": is_anonymous,
            "status": "Pending"
        }

        # id and created_at are generated by Supabase defaults.
        result = (
            supabase_admin.table("student_suggestions")
            .insert(suggestion)
            .execute()
        )

        if not result.data:
            return jsonify({
                "error": "Suggestion could not be saved."
            }), 500

        return jsonify({
            "success": True,
            "message": "Suggestion submitted successfully.",
            "suggestion": result.data[0]
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not submit your suggestion."
        }), 500


@app.route("/api/suggestions/<int:suggestion_id>", methods=["PATCH"])
def update_suggestion(suggestion_id):
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        # Never trust a role sent by the browser.
        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()
        status = str(data.get("status", "")).strip()

        if not status or len(status) > 50:
            return jsonify({"error": "A valid status is required."}), 400

        result = (
            supabase_admin.table("student_suggestions")
            .update({"status": status})
            .eq("id", suggestion_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Suggestion not found."}), 404

        return jsonify({
            "success": True,
            "suggestion": result.data[0]
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not update suggestion status."
        }), 500


@app.route("/api/suggestions/<int:suggestion_id>", methods=["DELETE"])
def delete_suggestion(suggestion_id):
    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        result = (
            supabase_admin.table("student_suggestions")
            .delete()
            .eq("id", suggestion_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Suggestion not found."}), 404

        return jsonify({
            "success": True,
            "message": "Suggestion deleted successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not delete suggestion."
        }), 500


# ==========================================
# ADMIN: GET ALL REGISTERED ACCOUNTS
# ==========================================

@app.route("/api/admin/accounts", methods=["GET"])
def get_registered_accounts():

    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        result = (
            supabase_admin.table("profiles")
            .select(
                "id, username, full_name, role, admission_number, "
                "class_name, section, roll_number, house"
            )
            .order("username", desc=False)
            .execute()
        )

        accounts = [
            format_profile(item)
            for item in (result.data or [])
        ]

        return jsonify({
            "success": True,
            "accounts": accounts
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not load registered accounts."
        }), 500
        # ==========================================
# ADMIN: UPDATE STUDENT HOUSE
# ==========================================

@app.route("/api/admin/accounts/<user_id>/house", methods=["PUT"])
def update_student_house(user_id):

    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        data = request.get_json() or {}
        house = data.get("house", "").strip()

        allowed_houses = [
            "Saket",
            "Nalanda",
            "Vikramshila",
            "Takshashila"
        ]

        if house not in allowed_houses:
            return jsonify({"error": "Invalid house selected."}), 400

        result = (
            supabase_admin.table("profiles")
            .update({"house": house})
            .eq("id", user_id)
            .eq("role", "student")
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Student account not found."}), 404

        return jsonify({
            "success": True,
            "message": "Student house updated successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not update student house."
        }), 500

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

# ==============================
# ACHIEVEMENTS API
# ==============================

@app.route("/api/achievements", methods=["GET"])
def get_achievements():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile:
            return jsonify({"error": "User profile not found"}), 404

        query = supabase_admin.table("achievements").select("*")

        if profile.get("role") != "admin":
            student_name = (profile.get("full_name") or "").strip()
            query = query.eq("student_name", student_name)

        result = query.order("created_at", desc=True).execute()

        return jsonify({
            "achievements": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load achievements."}), 500


@app.route("/api/achievements", methods=["POST"])
def add_achievement():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required"}), 403

        data = get_json()

        student_name = str(data.get("student_name", "")).strip()
        title = str(data.get("title", "")).strip()
        category = str(data.get("category", "")).strip()
        description = str(data.get("description", "")).strip()
        achievement_date = data.get("achievement_date") or None

        if not student_name or not title or not category:
            return jsonify({
                "error": "Student name, title and category are required"
            }), 400

        achievement = {
            "student_name": student_name,
            "title": title,
            "category": category,
            "description": description,
            "achievement_date": achievement_date
        }

        result = (
            supabase_admin.table("achievements")
            .insert(achievement)
            .execute()
        )

        return jsonify({
            "message": "Achievement added successfully",
            "achievement": result.data[0] if result.data else None
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not add achievement."}), 500


@app.route("/api/achievements/<achievement_id>", methods=["DELETE"])
def delete_achievement(achievement_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required"}), 403

        result = (
            supabase_admin.table("achievements")
            .delete()
            .eq("id", achievement_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Achievement not found"}), 404

        return jsonify({
            "message": "Achievement deleted successfully"
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not delete achievement."}), 500

# ==========================================
# ANNOUNCEMENTS - SUPABASE API
# ==========================================

@app.route("/api/announcements", methods=["GET"])
def get_announcements():

    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        query = (
            supabase_admin.table("announcements")
            .select("*")
            .order("created_at", desc=True)
        )

        # Students see only published announcements.
        # Admins can see all announcements.
        if profile.get("role") != "admin":
            query = query.eq("is_published", True)

        result = query.execute()

        return jsonify({
            "success": True,
            "announcements": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not load announcements."
        }), 500


@app.route("/api/announcements", methods=["POST"])
def create_announcement():

    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()

        title = str(data.get("title", "")).strip()
        content = str(
            data.get("content", data.get("text", ""))
        ).strip()

        category = str(
            data.get("category", data.get("club", ""))
        ).strip()

        author = (
            profile.get("full_name")
            or profile.get("name")
            or profile.get("username")
            or "Admin"
        )

        if not title or not content:
            return jsonify({
                "error": "Title and content are required."
            }), 400

        if len(title) > 150 or len(content) > 3000:
            return jsonify({
                "error": "Announcement is too long."
            }), 400

        announcement = {
            "title": title,
            "content": content,
            "category": category,
            "author": author,
            "is_published": True
        }

        result = (
            supabase_admin.table("announcements")
            .insert(announcement)
            .execute()
        )

        return jsonify({
            "success": True,
            "message": "Announcement published successfully.",
            "announcement": result.data[0] if result.data else None
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not publish announcement."
        }), 500


@app.route("/api/announcements/<announcement_id>", methods=["DELETE"])
def delete_announcement(announcement_id):

    user, error = get_authenticated_user()
    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "admin":
            return jsonify({"error": "Admin access required."}), 403

        result = (
            supabase_admin.table("announcements")
            .delete()
            .eq("id", announcement_id)
            .execute()
        )

        if not result.data:
            return jsonify({
                "error": "Announcement not found."
            }), 404

        return jsonify({
            "success": True,
            "message": "Announcement deleted successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({
            "error": "Could not delete announcement."
        }), 500

# ==========================================
# CLUBS & EVENTS - SUPABASE API
# ==========================================

# Helper: verify admin
def require_admin(user):
    profile = get_user_profile(user.id)

    if not profile or profile.get("role") != "admin":
        return None

    return profile


# ==========================================
# GET ALL CLUBS
# ==========================================

@app.route("/api/clubs", methods=["GET"])
def get_clubs():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        clubs_result = (
            supabase_admin.table("clubs")
            .select("*")
            .eq("is_active", True)
            .order("created_at", desc=False)
            .execute()
        )

        membership_result = (
            supabase_admin.table("club_memberships")
            .select("club_id")
            .execute()
        )

        counts = {}

        for membership in membership_result.data or []:
            club_id = str(membership["club_id"])
            counts[club_id] = counts.get(club_id, 0) + 1

        clubs = []

        for club in clubs_result.data or []:
            club["member_count"] = counts.get(str(club["id"]), 0)
            clubs.append(club)

        return jsonify({
            "success": True,
            "clubs": clubs
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load clubs."}), 500


# ==========================================
# ADD CLUB - ADMIN ONLY
# ==========================================

@app.route("/api/clubs", methods=["POST"])
def create_club():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()

        club_name = str(data.get("club_name", "")).strip()
        description = str(data.get("description", "")).strip()
        category = str(data.get("category", "")).strip()
        coordinator = str(data.get("coordinator", "")).strip()

        if not club_name or not description:
            return jsonify({
                "error": "Club name and description are required."
            }), 400

        if len(club_name) > 100 or len(description) > 500:
            return jsonify({"error": "Club details are too long."}), 400

        club = {
            "club_name": club_name,
            "description": description,
            "category": category or None,
            "coordinator": coordinator or None,
            "is_active": True
        }

        result = (
            supabase_admin.table("clubs")
            .insert(club)
            .execute()
        )

        return jsonify({
            "success": True,
            "message": "Club created successfully.",
            "club": result.data[0] if result.data else None
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not create club. Check whether the club name already exists."}), 500


# ==========================================
# EDIT CLUB - ADMIN ONLY
# ==========================================

@app.route("/api/clubs/<club_id>", methods=["PATCH"])
def update_club(club_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()
        updates = {}

        allowed_fields = [
            "club_name",
            "description",
            "category",
            "coordinator"
        ]

        for field in allowed_fields:
            if field in data:
                value = data[field]
                updates[field] = (
                    str(value).strip() if value is not None else None
                )

        if not updates:
            return jsonify({"error": "No valid fields provided."}), 400

        if updates.get("club_name") == "" or updates.get("description") == "":
            return jsonify({"error": "Club name and description cannot be empty."}), 400

        result = (
            supabase_admin.table("clubs")
            .update(updates)
            .eq("id", club_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Club not found."}), 404

        return jsonify({
            "success": True,
            "message": "Club updated successfully.",
            "club": result.data[0]
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not update club."}), 500


# ==========================================
# DELETE CLUB - ADMIN ONLY
# ==========================================

@app.route("/api/clubs/<club_id>", methods=["DELETE"])
def delete_club(club_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        # Remove memberships first to avoid foreign-key conflicts.
        supabase_admin.table("club_memberships").delete().eq(
            "club_id", club_id
        ).execute()

        result = (
            supabase_admin.table("clubs")
            .delete()
            .eq("id", club_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Club not found."}), 404

        return jsonify({
            "success": True,
            "message": "Club and its memberships deleted successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not delete club."}), 500


# ==========================================
# JOIN CLUB - STUDENT ONLY
# ==========================================

@app.route("/api/clubs/<club_id>/join", methods=["POST"])
def join_club(club_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        if profile.get("role") != "student":
            return jsonify({"error": "Only students can join clubs."}), 403

        club_result = (
            supabase_admin.table("clubs")
            .select("id")
            .eq("id", club_id)
            .eq("is_active", True)
            .limit(1)
            .execute()
        )

        if not club_result.data:
            return jsonify({"error": "Active club not found."}), 404

        existing = (
            supabase_admin.table("club_memberships")
            .select("id")
            .eq("club_id", club_id)
            .eq("student_id", str(user.id))
            .limit(1)
            .execute()
        )

        if existing.data:
            return jsonify({"error": "You have already joined this club."}), 409

        result = (
            supabase_admin.table("club_memberships")
            .insert({
                "club_id": club_id,
                "student_id": str(user.id)
            })
            .execute()
        )

        return jsonify({
            "success": True,
            "message": "You joined the club successfully.",
            "membership": result.data[0] if result.data else None
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not join this club."}), 500


# ==========================================
# LEAVE CLUB - STUDENT ONLY
# ==========================================

@app.route("/api/clubs/<club_id>/leave", methods=["DELETE"])
def leave_club(club_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "student":
            return jsonify({"error": "Student access required."}), 403

        result = (
            supabase_admin.table("club_memberships")
            .delete()
            .eq("club_id", club_id)
            .eq("student_id", str(user.id))
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Club membership not found."}), 404

        return jsonify({
            "success": True,
            "message": "You left the club successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not leave this club."}), 500


# ==========================================
# VIEW CLUB MEMBERS - ADMIN ONLY
# ==========================================

@app.route("/api/clubs/<club_id>/members", methods=["GET"])
def get_club_members(club_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        memberships = (
            supabase_admin.table("club_memberships")
            .select("student_id, joined_at")
            .eq("club_id", club_id)
            .execute()
        )

        members = []

        for membership in memberships.data or []:
            student = get_user_profile(membership["student_id"])

            if student:
                members.append({
                    "id": student.get("id"),
                    "username": student.get("username"),
                    "student_name": student.get("full_name"),
                    "class_name": student.get("class_name"),
                    "section": student.get("section"),
                    "house": student.get("house"),
                    "joined_at": membership.get("joined_at")
                })

        return jsonify({
            "success": True,
            "members": members
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load club members."}), 500


# ==========================================
# GET EVENTS
# ==========================================

@app.route("/api/events", methods=["GET"])
def get_events():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        result = (
            supabase_admin.table("events")
            .select("*")
            .order("event_date", desc=False)
            .execute()
        )

        return jsonify({
            "success": True,
            "events": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load events."}), 500


# ==========================================
# ADD EVENT - ADMIN ONLY
# ==========================================

@app.route("/api/events", methods=["POST"])
def create_event():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()

        title = str(data.get("title", "")).strip()
        description = str(data.get("description", "")).strip()
        event_date = str(data.get("event_date", "")).strip()
        location = str(data.get("location", "")).strip()
        category = str(data.get("category", "")).strip()

        if not title or not event_date:
            return jsonify({
                "error": "Event title and date are required."
            }), 400

        if len(title) > 150 or len(description) > 1000:
            return jsonify({"error": "Event details are too long."}), 400

        event = {
            "title": title,
            "description": description or None,
            "event_date": event_date,
            "location": location or None,
            "category": category or None,
            "registration_open": True
        }

        result = (
            supabase_admin.table("events")
            .insert(event)
            .execute()
        )

        return jsonify({
            "success": True,
            "message": "Event created successfully.",
            "event": result.data[0] if result.data else None
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not create event. Check the event date and details."}), 500


# ==========================================
# DELETE EVENT - ADMIN ONLY
# ==========================================

@app.route("/api/events/<event_id>", methods=["DELETE"])
def delete_event(event_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        # Remove registrations first to avoid foreign-key conflicts.
        supabase_admin.table("event_registrations").delete().eq(
            "event_id", event_id
        ).execute()

        result = (
            supabase_admin.table("events")
            .delete()
            .eq("id", event_id)
            .execute()
        )

        if not result.data:
            return jsonify({"error": "Event not found."}), 404

        return jsonify({
            "success": True,
            "message": "Event and its registrations deleted successfully."
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not delete event."}), 500


# ==========================================
# REGISTER FOR EVENT - STUDENT ONLY
# ==========================================

@app.route("/api/events/<event_id>/register", methods=["POST"])
def register_for_event(event_id):
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile:
            return jsonify({"error": "Profile not found."}), 404

        if profile.get("role") != "student":
            return jsonify({"error": "Only students can register for events."}), 403

        event_result = (
            supabase_admin.table("events")
            .select("*")
            .eq("id", event_id)
            .limit(1)
            .execute()
        )

        if not event_result.data:
            return jsonify({"error": "Event not found."}), 404

        event = event_result.data[0]

        if event.get("registration_open") is False:
            return jsonify({"error": "Event registration is closed."}), 400

        username = profile.get("username")
        student_name = profile.get("full_name") or username

        existing = (
            supabase_admin.table("event_registrations")
            .select("id")
            .eq("event_id", event_id)
            .eq("username", username)
            .limit(1)
            .execute()
        )

        if existing.data:
            return jsonify({"error": "You have already registered for this event."}), 409

        registration = {
            "event_id": event_id,
            "username": username,
            "student_name": student_name,
            "class_name": profile.get("class_name"),
            "section": profile.get("section"),
            "registration_status": "registered"
        }

        result = (
            supabase_admin.table("event_registrations")
            .insert(registration)
            .execute()
        )

        return jsonify({
            "success": True,
            "message": "Event registration successful.",
            "registration": result.data[0] if result.data else None
        }), 201

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not register for this event."}), 500


# ==========================================
# VIEW EVENT REGISTRATIONS - ADMIN ONLY
# ==========================================

@app.route("/api/events/registrations", methods=["GET"])
def get_event_registrations():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        result = (
            supabase_admin.table("event_registrations")
            .select("*")
            .order("created_at", desc=True)
            .execute()
        )

        return jsonify({
            "success": True,
            "registrations": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load event registrations."}), 500
        
# ==========================================
# GET MY CLUB MEMBERSHIPS - STUDENT
# ==========================================

@app.route("/api/clubs/my-memberships", methods=["GET"])
def get_my_club_memberships():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "student":
            return jsonify({"error": "Student access required."}), 403

        result = (
            supabase_admin.table("club_memberships")
            .select("club_id, joined_at")
            .eq("student_id", str(user.id))
            .execute()
        )

        return jsonify({
            "success": True,
            "memberships": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load your club memberships."}), 500


# ==========================================
# GET MY EVENT REGISTRATIONS - STUDENT
# ==========================================

@app.route("/api/events/my-registrations", methods=["GET"])
def get_my_event_registrations():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "student":
            return jsonify({"error": "Student access required."}), 403

        result = (
            supabase_admin.table("event_registrations")
            .select("*")
            .eq("username", profile.get("username"))
            .order("created_at", desc=True)
            .execute()
        )

        return jsonify({
            "success": True,
            "registrations": result.data or []
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load your event registrations."}), 500


# ==========================================
# ATTENDANCE SYSTEM - SUPABASE API
# ==========================================

# ADMIN: GET STUDENTS OF A CLASS/SECTION
@app.route("/api/attendance/students", methods=["GET"])
def get_attendance_students():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        class_name = request.args.get("class_name", "9").strip()
        section = request.args.get("section", "E").strip()
        attendance_date = request.args.get("date", "").strip()

        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", attendance_date):
            return jsonify({"error": "A valid attendance date is required."}), 400

        students_result = (
            supabase_admin.table("profiles")
            .select("id, username, full_name, class_name, section, roll_number, house")
            .eq("role", "student")
            .eq("class_name", class_name)
            .eq("section", section)
            .execute()
        )

        attendance_result = (
            supabase_admin.table("attendance")
            .select("student_id, status")
            .eq("class_name", class_name)
            .eq("section", section)
            .eq("attendance_date", attendance_date)
            .execute()
        )

        attendance_map = {
            str(item["student_id"]): item["status"]
            for item in attendance_result.data or []
        }

        students = []

        for student in students_result.data or []:
            student_id = str(student["id"])

            students.append({
                "id": student_id,
                "username": student.get("username"),
                "student_name": student.get("full_name"),
                "class_name": student.get("class_name"),
                "section": student.get("section"),
                "roll_number": student.get("roll_number"),
                "house": student.get("house"),
                "status": attendance_map.get(student_id)
            })

        students.sort(
            key=lambda item: (
                int(item["roll_number"])
                if str(item.get("roll_number", "")).isdigit()
                else 9999
            )
        )

        return jsonify({
            "success": True,
            "students": students
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load attendance students."}), 500


# ADMIN: MARK OR UPDATE ATTENDANCE
@app.route("/api/attendance/mark", methods=["POST"])
def mark_attendance():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = require_admin(user)

        if not profile:
            return jsonify({"error": "Admin access required."}), 403

        data = get_json()

        attendance_date = str(data.get("attendance_date", "")).strip()
        class_name = str(data.get("class_name", "9")).strip()
        section = str(data.get("section", "E")).strip()
        attendance_list = data.get("attendance")

        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", attendance_date):
            return jsonify({"error": "Invalid attendance date."}), 400

        if not isinstance(attendance_list, list) or not attendance_list:
            return jsonify({"error": "No attendance records provided."}), 400

        student_ids = [
            str(item.get("student_id", ""))
            for item in attendance_list
            if isinstance(item, dict)
        ]

        if len(student_ids) != len(attendance_list):
            return jsonify({"error": "Invalid attendance data."}), 400

        if len(set(student_ids)) != len(student_ids):
            return jsonify({"error": "Duplicate students in attendance list."}), 400

        valid_students_result = (
            supabase_admin.table("profiles")
            .select("id, username, full_name")
            .eq("role", "student")
            .eq("class_name", class_name)
            .eq("section", section)
            .in_("id", student_ids)
            .execute()
        )

        valid_students = {
            str(student["id"]): student
            for student in valid_students_result.data or []
        }

        if len(valid_students) != len(student_ids):
            return jsonify({
                "error": "Some students do not belong to the selected class and section."
            }), 400

        records = []

        for item in attendance_list:
            student_id = str(item.get("student_id", ""))
            status = str(item.get("status", "")).strip().lower()

            if status not in ["present", "absent"]:
                return jsonify({"error": "Invalid attendance status."}), 400

            student = valid_students[student_id]

            records.append({
                "student_id": student_id,
                "username": student.get("username"),
                "student_name": student.get("full_name"),
                "class_name": class_name,
                "section": section,
                "attendance_date": attendance_date,
                "status": status,
                "marked_by": str(user.id)
            })

        result = (
            supabase_admin.table("attendance")
            .upsert(
                records,
                on_conflict="student_id,attendance_date"
            )
            .execute()
        )

        return jsonify({
            "success": True,
            "message": "Attendance saved successfully.",
            "saved_count": len(result.data or [])
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not save attendance."}), 500


# STUDENT: GET OWN ATTENDANCE
@app.route("/api/attendance/my", methods=["GET"])
def get_my_attendance():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "student":
            return jsonify({"error": "Student access required."}), 403

        result = (
            supabase_admin.table("attendance")
            .select("*")
            .eq("student_id", str(user.id))
            .order("attendance_date", desc=True)
            .execute()
        )

        records = result.data or []

        return jsonify({
            "success": True,
            "attendance": records
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not load your attendance."}), 500


# STUDENT: GET ATTENDANCE SUMMARY FOR DASHBOARD
@app.route("/api/attendance/summary", methods=["GET"])
def get_attendance_summary():
    user, error = get_authenticated_user()

    if error:
        return jsonify({"error": error}), 401

    try:
        profile = get_user_profile(user.id)

        if not profile or profile.get("role") != "student":
            return jsonify({"error": "Student access required."}), 403

        result = (
            supabase_admin.table("attendance")
            .select("attendance_date, status")
            .eq("student_id", str(user.id))
            .execute()
        )

        records = result.data or []

        present = sum(
            1 for item in records if item.get("status") == "present"
        )

        absent = sum(
            1 for item in records if item.get("status") == "absent"
        )

        total = present + absent
        percentage = round((present / total) * 100, 1) if total else 0

        monthly = {}

        for item in records:
            month = str(item.get("attendance_date", ""))[:7]

            if not month:
                continue

            if month not in monthly:
                monthly[month] = {"present": 0, "absent": 0}

            status = item.get("status")

            if status in ["present", "absent"]:
                monthly[month][status] += 1

        monthly_data = [
            {
                "month": month,
                "present": values["present"],
                "absent": values["absent"]
            }
            for month, values in sorted(monthly.items())
        ]

        return jsonify({
            "success": True,
            "summary": {
                "present": present,
                "absent": absent,
                "total": total,
                "percentage": percentage
            },
            "monthly": monthly_data
        }), 200

    except Exception:
        traceback.print_exc()
        return jsonify({"error": "Could not calculate attendance summary."}), 500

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

