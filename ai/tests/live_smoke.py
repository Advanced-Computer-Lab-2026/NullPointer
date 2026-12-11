"""Run a provider round trip with synthetic data and print only pass/fail metadata."""

from ai.agent import next_turn


def main():
    tools = [{
        "name": "my_schedule",
        "description": "Read my visible weekly schedule and lab locations.",
        "parameters": {"type": "object", "properties": {}},
    }]
    question = "Call my_schedule to answer: when is my next lab and where?"
    first = next_turn({
        "role": "normal_student",
        "now": "2026-12-06T07:00:00Z",
        "messages": [{"type": "user", "content": question}],
        "tools": tools,
    })
    assert first["type"] == "tool" and first["name"] == "my_schedule"
    second = next_turn({
        "role": "normal_student",
        "now": "2026-12-06T07:00:00Z",
        "messages": [
            {"type": "user", "content": question},
            {"type": "assistant", "toolCall": {"id": first["id"], "name": first["name"]}},
            {"type": "tool", "toolCallId": first["id"], "content": '{"days":[{"day":"Sunday","sessions":[{"type":"lab","startTime":"10:00","endTime":"11:30","location":"C1.101"}]}]}'},
        ],
        "tools": tools,
    })
    assert second["type"] == "answer"
    assert "Sunday" in second["content"] and "C1.101" in second["content"]
    print("Anthropic tool and answer round trip passed")


if __name__ == "__main__":
    main()
