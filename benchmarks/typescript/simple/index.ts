import { Schema, Model, model } from 'mongoose';

interface User {
  name: string;
  email: string;
  avatar?: string;
}

interface UserModelInterface extends Model<User> {
  fetchUser(name: string): Promise<User>;
}

const schema = new Schema<User>({
  name: { type: String, required: true },
  email: { type: String, required: true },
  avatar: String
});

const UserModel = model<User, UserModelInterface>('User', schema);

// gh-16776: `string[]` projection used to make `ApplyProjection` treat the array as an object projection, ~10x slower type checking
const fields: string[] = ['email'];
UserModel.find({}, fields);
