import Joi from 'joi';

const needed = (s) => s.when('NODE_ENV', { is: 'production', then: Joi.required() });
const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(4000),
  CORS_ORIGIN: Joi.string().pattern(/^https?:\/\/[^,\s/]+(,\s*https?:\/\/[^,\s/]+)*$/).default('http://localhost:3000'),
  MONGODB_URI: needed(Joi.string()),
  JWT_SECRET: needed(Joi.string().min(32)).default('development-only-secret-change-me-0000'),
  // Without a Brevo key the site runs with email switched off: see emailOn below.
  BREVO_API_KEY: Joi.string().trim().allow(''),
  EMAIL_FROM: Joi.string().trim().allow('').when('BREVO_API_KEY', { is: Joi.string().trim().min(1).required(), then: Joi.string().trim().min(3).invalid('').required() }),
  // Video calls stay switched off until both are set: see videoOn below.
  TURN_KEY_ID: Joi.string().trim().allow(''),
  TURN_KEY_SECRET: Joi.string().trim().allow(''),
}).unknown();

export function loadConfig(env = process.env) {
  const { value, error } = schema.validate(env);
  // Name the bad setting only, so that its value never reaches the logs.
  if (error) throw new Error(`Invalid setting: ${error.details[0].path.join('.')}`);
  const callRelay = Boolean(value.TURN_KEY_ID && value.TURN_KEY_SECRET);
  return {
    env: value.NODE_ENV, port: value.PORT, corsOrigin: value.CORS_ORIGIN.split(',').map((o) => o.trim()),
    mongoUri: value.MONGODB_URI, jwtSecret: value.JWT_SECRET,
    brevoKey: value.BREVO_API_KEY, emailFrom: value.EMAIL_FROM,
    // Off: new members go straight in and their address is marked as not confirmed.
    // On: they need an emailed code. With no database (local work) codes print in the terminal.
    emailOn: Boolean(value.BREVO_API_KEY) || !value.MONGODB_URI,
    turnKeyId: value.TURN_KEY_ID, turnKeySecret: value.TURN_KEY_SECRET, callRelay,
    // Without the relay a call would show each member's internet address to the other, so it is only allowed for local work.
    videoOn: callRelay || !value.MONGODB_URI,
  };
}
