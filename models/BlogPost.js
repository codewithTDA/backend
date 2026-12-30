const mongoose = require('mongoose');

const blogPostSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160
  },
  slug: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  summary: {
    type: String,
    required: true,
    trim: true,
    maxlength: 320
  },
  body: {
    type: String,
    default: '',
    trim: true,
    maxlength: 100000
  },
  htmlContent: {
    type: String,
    trim: true,
    maxlength: 100000,
    default: ''
  },
  author: {
    type: String,
    trim: true,
    maxlength: 100,
    default: 'LegalNotes Editorial Team'
  },
  imageUrl: {
    type: String,
    trim: true,
    default: ''
  },
  articlePdfUrl: {
    type: String,
    trim: true,
    default: ''
  },
  articlePdfName: {
    type: String,
    trim: true,
    maxlength: 255,
    default: ''
  },
  tags: {
    type: [String],
    default: []
  },
  published: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

module.exports = mongoose.model('BlogPost', blogPostSchema);
