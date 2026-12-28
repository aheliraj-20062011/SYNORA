from flask import Flask, request, jsonify
from flask_cors import CORS
from google import genai
from dotenv import load_dotenv
from pathlib import Path
import os
import traceback

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = Flask(__name__)
CORS(app)

api_key = os.getenv("GEMINI_API_KEY")

if not api_key:
    raise ValueError("GEMINI_API_KEY is missing. Check your .env file.")

client = genai.Client(api_key=api_key)


@app.route("/chat", methods=["POST"])
def chat():
    print("CHAT REQUEST RECEIVED", flush=True)
    print("TEST: NEW APP.PY IS RUNNING", flush=True)

    try:
        data = request.get_json(silent=True) or {}
        question = data.get("message", "").strip()

        if not question:
            return jsonify({"reply": "Please enter a question."}), 400

        print("SENDING QUESTION TO GEMINI...", flush=True)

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

        print("GEMINI RESPONSE RECEIVED", flush=True)

        return jsonify({
            "reply": response.text or "I could not generate a response."
        })

    except Exception:
        print("GEMINI ERROR DETAILS:", flush=True)
        traceback.print_exc()

        return jsonify({
            "reply": "Sorry, SYNORA AI could not connect to Gemini."
        }), 500


if __name__ == "__main__":
    print("Starting SYNORA AI server...", flush=True)
    app.run(host="127.0.0.1", port=5000, debug=False)