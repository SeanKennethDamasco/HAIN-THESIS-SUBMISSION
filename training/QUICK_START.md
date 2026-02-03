# HAIN Training - Quick Start Guide

## Step-by-Step Instructions

### 1. Prepare Your Files

```
Your Google Drive:
MyDrive/
└── hain_training/
    └── All_Regions_Combined_finetune.jsonl  ← Upload this
```

### 2. Get Hugging Face Token

1. Go to: https://huggingface.co/settings/tokens
2. Click **"New token"**
3. Name: `hain-training`
4. Permission: **Write**
5. Copy the token (starts with `hf_...`)

### 3. Open Google Colab

1. Go to: https://colab.research.google.com
2. File → New notebook
3. Runtime → Change runtime type → **GPU** → **T4 GPU**

### 4. Run the Training

Copy each cell from `hain_finetune.ipynb` and run them in order:

| Cell | What it does | Time |
|------|-------------|------|
| 1 | Install packages | 2-3 min |
| 2 | Mount Google Drive | 10 sec |
| 3 | Login to Hugging Face | 10 sec |
| 4 | Set configuration | Instant |
| 5 | Load dataset | 30 sec |
| 6 | Load model | 3-5 min |
| 7 | Setup trainer | 10 sec |
| 8 | **TRAIN** | 2-6 hours |
| 9 | Save to HF Hub | 5-10 min |
| 10 | Generate embeddings | 2-3 min |
| 11 | Test model | 30 sec |
| 12 | Test RAG | 10 sec |

### 5. After Training

Download these files from Google Drive:
- `hain_embeddings.pkl` - For RAG search

Your model is saved at:
- `https://huggingface.co/YOUR_USERNAME/hain-recipe-model`

---

## Common Issues

### "CUDA out of memory"
In Cell 4, change:
```python
BATCH_SIZE = 1  # Reduce from 2
MAX_SEQ_LENGTH = 1024  # Reduce from 2048
```

### "Runtime disconnected"
- Colab free tier has limits
- Try again later or get Colab Pro

### Model not saving
- Make sure HF token has **Write** permission
- Re-run Cell 3 to login again

---

## Integration with HAIN App

After training, you have 2 options:

### Option A: Use Hugging Face Inference API (Easy)
```javascript
// In your Node.js backend
const response = await fetch(
  `https://api-inference.huggingface.co/models/YOUR_USERNAME/hain-recipe-model`,
  {
    headers: { Authorization: `Bearer ${HF_TOKEN}` },
    method: "POST",
    body: JSON.stringify({ inputs: prompt })
  }
);
```

### Option B: Deploy Python Microservice (More Control)
See `inference_example.py` for a Flask API you can deploy on:
- Railway
- Render
- Heroku
- AWS Lambda

---

## What You'll Have

After completing this training:

1. **Fine-tuned Model** (`hain-recipe-model`)
   - Trained specifically on Filipino recipes
   - Understands Tagalog ingredients
   - Returns structured JSON responses

2. **RAG Embeddings** (`hain_embeddings.pkl`)
   - Fast recipe search
   - Ingredient-based matching
   - Similarity scoring

3. **Combined System**
   - User asks for recipe → RAG finds similar recipes → Model generates response
   - Best of both worlds!
