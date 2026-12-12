const mongoose = require('mongoose');

const reviewDataSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  rating: {
    type: Number,
    required: true
  }
}, { timestamps: true, collection: 'reviewData' });

module.exports = mongoose.model('ReviewData', reviewDataSchema);
