"""SmartLearn AI service. Settings may stand in ai-service/.env, the environment comes first."""

from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:  # It comes with uvicorn[standard]. Without it only the environment counts.
    pass
else:
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
