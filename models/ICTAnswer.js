const mongoose = require('mongoose');

const ictAnswerSchema = new mongoose.Schema({
  questionNumber: {
    type: Number,
    required: true,
    unique: true,
    min: 1
  },
  slug: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  question: {
    type: String,
    required: true,
    trim: true,
    maxlength: 300
  },
  summary: {
    type: String,
    required: true,
    trim: true,
    maxlength: 500
  },
  answer: {
    type: String,
    required: true,
    trim: true,
    maxlength: 40000
  },
  landmarkJudgments: [{
    name: { type: String, required: true, trim: true },
    citation: { type: String, trim: true, default: '' },
    principle: { type: String, required: true, trim: true }
  }],
  sourceUrl: {
    type: String,
    trim: true,
    default: 'https://www.lawjunction.co.in/2023/09/50-sample-question-from-indian-contract.html'
  },
  published: {
    type: Boolean,
    default: true
  }
}, { timestamps: true, collection: 'ictanswer' });

module.exports = mongoose.model('ICTAnswer', ictAnswerSchema);
