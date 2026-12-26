import os
from pathlib import Path

from sarvamai import SarvamAI

for line in Path(__file__).with_name(".env").read_text(encoding="utf-8-sig").splitlines():
    name, _, value = line.partition("=")
    value = value.strip()
    if name.strip() == "SARVAM_API_KEY" and value:
        if len(value) >= 2 and value[0] in "\"'" and value[-1] == value[0]:
            value = value[1:-1]
        os.environ.setdefault("SARVAM_API_KEY", value)
        break

api_key = os.getenv("SARVAM_API_KEY")
if not api_key:
    raise SystemExit("Paste your Sarvam API key after SARVAM_API_KEY= in .env.")

client = SarvamAI(api_subscription_key=api_key)
response = client.chat.completions_v2(
    model="sarvam-105b-conversations",
    messages=[{"role": "user", "content": "What is the capital of India?"}],
    max_tokens=64,
)
print(response.choices[0].message.content)
