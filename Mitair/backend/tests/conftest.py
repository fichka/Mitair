import os


# Keep the test suite deterministic and prevent accidental paid API calls from
# a developer's local .env. The dedicated Gemini test enables a mocked key.
os.environ["MITAIR_GEMINI_API_KEY"] = ""
