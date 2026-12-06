"""Check the local Python HTTP endpoint with synthetic tool data only."""

import json
from urllib.request import Request, urlopen


URL = "http://127.0.0.1:8001/v1/turn"
TOOLS = [{
    "name": "my_schedule",
    "description": "Read my visible weekly schedule and lab locations.",
    "parameters": {"type": "object", "properties": {}},
}]


def turn(messages):
    payload = json.dumps({
        "version": 1,
        "role": "normal_student",
        "now": "2026-12-06T07:00:00Z",
        "messages": messages,
        "tools": TOOLS,
    }).encode()
    request = Request(URL, data=payload, headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def main():
    question = "Call my_schedule to answer: when is my next lab and where?"
    first = turn([{"type": "user", "content": question}])
    assert first["type"] == "tool" and first["name"] == "my_schedule"
    second = turn([
        {"type": "user", "content": question},
        {"type": "assistant", "toolCall": {"id": first["id"], "name": first["name"]}},
        {"type": "tool", "toolCallId": first["id"], "content": '{"days":[{"day":"Sunday","sessions":[{"type":"lab","startTime":"10:00","location":"C1.101"}]}]}'},
    ])
    assert second["type"] == "answer"
    assert "Sunday" in second["content"] and "C1.101" in second["content"]
    print("Ask Wovn Python HTTP and Anthropic synthetic round trip passed")


if __name__ == "__main__":
    main()
