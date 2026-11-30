import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    // FR-15: study-session reminders (shown by the browser while StudyMate is open, and added to exported calendars).
    preferences: {
      remindersEnabled: { type: Boolean, default: false },
      reminderMinutes: { type: Number, enum: [5, 10, 15, 30, 60], default: 10 },
    },
  },
  { timestamps: true }
);

userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    createdAt: this.createdAt,
    preferences: { remindersEnabled: Boolean(this.preferences?.remindersEnabled), reminderMinutes: this.preferences?.reminderMinutes || 10 },
  };
};

export const User = mongoose.model('User', userSchema);
