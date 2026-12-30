const mongoose = require('mongoose');

const ictAnswerSchema = new mongoose.Schema({
  questionNumber: {
    type: Number,
    required: true,
    min: 1
  },
  slug: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  language: {
    type: String,
    enum: ['en', 'hi'],
    default: 'en',
    required: true
  },
  subject: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
    default: 'Indian Contract Act, 1872'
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
    default: '',
    trim: true,
    maxlength: 40000
  },
  htmlContent: {
    type: String,
    trim: true,
    maxlength: 40000,
    default: ''
  },
  answerPdfUrl: {
    type: String,
    trim: true,
    default: ''
  },
  answerPdfName: {
    type: String,
    trim: true,
    maxlength: 255,
    default: ''
  },
  landmarkJudgments: [{
    name: { type: String, required: true, trim: true },
    citation: { type: String, trim: true, default: '' },
    principle: { type: String, required: true, trim: true }
  }],
  published: {
    type: Boolean,
    default: true
  }
}, { timestamps: true, collection: 'ictanswer' });

ictAnswerSchema.index({ language: 1, subject: 1, questionNumber: 1 }, { unique: true });

module.exports = mongoose.model('ICTAnswer', ictAnswerSchema);
