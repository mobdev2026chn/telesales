const mongoose = require('mongoose');

const EmployeeTypeSchema = new mongoose.Schema({
  value: { type: String, required: true, unique: true, trim: true, lowercase: true },
  label: { type: String, required: true, trim: true },
  deleted: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('EmployeeType', EmployeeTypeSchema);
