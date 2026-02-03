# HAIN Model Training Guide

## Overview

This guide will help you fine-tune a language model for the HAIN Filipino Recipe Assistant using:

1. **Fine-tuned Model** - Trained on your recipe dataset
2. **RAG (Retrieval Augmented Generation)** - Using embeddings for context retrieval

## Architecture

```
User Query → Embedding Search (RAG) → Retrieved Context + Fine-tuned Model → Response
```

---

## Prerequisites

1. Google Account (for Google Colab)
2. Hugging Face Account (free) - https://huggingface.co/join
3. Your dataset: `All_Regions_Combined_finetune.jsonl`

---

## Step 1: Setup Hugging Face Account

1. Go to https://huggingface.co/join and create an account
2. Go to https://huggingface.co/settings/tokens
3. Click "New token" → Name it "hain-training" → Select "Write" permission
4. Copy and save the token (you'll need it in Colab)
   token: HF_TOKEN_REDACTED

---

## Step 2: Upload Dataset to Google Drive

1. Go to https://drive.google.com
2. Create a folder called `hain_training`
3. Upload these files to the folder:
   - `All_Regions_Combined_finetune.jsonl`

---

## Step 3: Open Google Colab

1. Go to https://colab.research.google.com
2. Click "File" → "New notebook"
3. Click "Runtime" → "Change runtime type"
4. Select **GPU** → Choose **T4 GPU** (free tier) or **A100** (if you have Colab Pro)
5. Click "Save"

---

## Step 4: Run the Training Notebook

Copy and paste each cell from `hain_finetune.ipynb` into your Colab notebook.

The notebook will:

1. Install required libraries
2. Load your dataset from Google Drive
3. Fine-tune Mistral-7B using QLoRA (memory efficient)
4. Save the model to Hugging Face Hub
5. Generate embeddings for RAG

---

## Step 5: After Training

Once training is complete, you'll have:

1. **Fine-tuned model** on Hugging Face Hub: `your-username/hain-recipe-model`
2. **Embeddings file**: `hain_embeddings.pkl` for RAG

---

## Using the Model

### Option A: Local Inference (with GPU)

```python
from transformers import AutoModelForCausalLM, AutoTokenizer

model = AutoModelForCausalLM.from_pretrained("your-username/hain-recipe-model")
tokenizer = AutoTokenizer.from_pretrained("your-username/hain-recipe-model")
```

### Option B: API Integration (Recommended for Mobile)

Use the model through Hugging Face Inference API or deploy on services like:

- Hugging Face Inference Endpoints
- RunPod
- Modal
- Replicate

---

## File Structure

```
training/
├── TRAINING_GUIDE.md          # This guide
├── hain_finetune.ipynb        # Main training notebook
├── rag_embeddings.py          # RAG embedding generation
├── inference_example.py       # How to use the trained model
└── requirements.txt           # Dependencies
```

---

## Estimated Training Time

| GPU Type   | Training Time | Cost |
| ---------- | ------------- | ---- |
| T4 (Free)  | 4-6 hours     | Free |
| A100 (Pro) | 1-2 hours     | ~$10 |
| V100 (Pro) | 2-3 hours     | ~$5  |

---

## Troubleshooting

### "CUDA out of memory"

- Reduce `per_device_train_batch_size` to 1
- Reduce `max_seq_length` to 512

### "Runtime disconnected"

- Colab has usage limits. Try again later or upgrade to Pro.

### Model not saving

- Check your Hugging Face token has "Write" permission

---

## Next Steps

After training:

1. Test the model using `inference_example.py`
2. Integrate with your HAIN backend
3. Set up RAG using the embeddings

For questions, refer to:

- Hugging Face Docs: https://huggingface.co/docs
- QLoRA Paper: https://arxiv.org/abs/2305.14314
