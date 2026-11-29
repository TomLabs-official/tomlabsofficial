import json
import sys

import torch
from transformers import AutoTokenizer, AutoModelForCausalLM

MODEL_DIR = "tomlabs-shakespeare"

weights_path = f"{MODEL_DIR}/model.safetensors"
with open(weights_path, encoding="utf-8") as weights_file:
    if weights_file.readline().strip() == "version https://git-lfs.github.com/spec/v1":
        error = (
            "The Shakespeare GPT weights are a Git LFS pointer, not model data. "
            "Install Git LFS and run `git lfs pull` in the repository, then restart."
        )
        if "--jsonl" in sys.argv[1:]:
            print(json.dumps({"error": error}), flush=True)
        raise SystemExit(error)

tokenizer = AutoTokenizer.from_pretrained(MODEL_DIR)
model = AutoModelForCausalLM.from_pretrained(MODEL_DIR)
model.eval()


def generate_response(prompt):
    inputs = tokenizer(
        prompt,
        return_tensors="pt"
    )

    with torch.no_grad():
        outputs = model.generate(
            **inputs,
            max_new_tokens=100,
            do_sample=True,
            temperature=0.8,
            top_p=0.9,
            pad_token_id=tokenizer.eos_token_id
        )

    prompt_length = inputs["input_ids"].shape[-1]
    return tokenizer.decode(
        outputs[0][prompt_length:],
        skip_special_tokens=True
    ).strip()


if "--jsonl" in sys.argv[1:]:
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        request = json.loads(line)
        prompt = request.get("prompt")
        if not isinstance(prompt, str):
            print(json.dumps({"error": "prompt must be a string"}), flush=True)
            continue
        print(json.dumps({"reply": generate_response(prompt)}), flush=True)
else:
    while True:
        try:
            prompt = input("USER: ")
        except EOFError:
            break
        print(generate_response(prompt), flush=True)
