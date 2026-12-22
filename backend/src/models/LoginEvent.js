import mongoose from 'mongoose';

// One row per sign-in and sign-out, with the location the browser reported at that moment (null when geolocation
// was off, denied, or unavailable). Purely a log - nothing here is read back to drive any other feature.
const loginEventSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['login', 'logout'], required: true },
    at: { type: Date, default: Date.now },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    place: { type: String, default: '' }, // readable name of the spot (looked up after the sign-in, so it can arrive a moment later)
    ip: { type: String, default: '' }
  },
  { timestamps: false }
);

loginEventSchema.index({ user: 1, at: -1 });

export const LoginEventModel = mongoose.model('LoginEvent', loginEventSchema);
export default LoginEventModel;
