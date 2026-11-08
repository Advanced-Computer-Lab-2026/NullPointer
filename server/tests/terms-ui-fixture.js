// Disposable browser QA server: real HTTP layers with in-memory persistence only.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'academic-term-browser-qa-only';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/unused_browser_qa';

const { default: app } = await import('../src/app.js');
const { default: User } = await import('../src/models/User.js');
const { default: RevokedToken } = await import('../src/models/RevokedToken.js');
const { default: Term } = await import('../src/models/Term.js');
const records = new Map();
// Fixture tokens are not revoked; avoid contacting MongoDB during authentication.
RevokedToken.exists = async function findFixtureRevocation() {
  return null;
};
const accounts = [
  {
    _id: '64b000000000000000000001',
    email: 'qa.admin@guc.edu.eg',
    fullName: 'QA Administrator',
    role: 'administrator',
    isActive: true,
  },
  {
    _id: '64b000000000000000000002',
    email: 'qa.advisor@guc.edu.eg',
    fullName: 'QA Advisor',
    role: 'advisor',
    isActive: true,
  },
];

// Authenticate only disposable fixture accounts; no real accounts are queried.
User.findOne = function findFixtureAccount({ email }) {
  // Mimic the model selection chain used by the real login service.
  return {
    select: async function selectFixtureAccount() {
      // Match the entered login to a disposable fixture identity.
      const account = accounts.find(function matchEmail(candidate) {
        return candidate.email === email;
      });
      if (!account) return null;
      return {
        ...account,
        // Compare against the documented dummy password only.
        comparePassword: async function compareFixturePassword(password) {
          return password === 'QaOnly123!';
        },
      };
    },
  };
};

// Resolve authenticated identities from the disposable in-memory account list.
User.findById = async function findFixtureById(id) {
  // Match the JWT subject to a fixture identity.
  return (
    accounts.find(function matchId(candidate) {
      return candidate._id === String(id);
    }) ?? null
  );
};

// Enforce the real model validation and emulate the unique index for browser feedback.
async function persistFixtureTerm(term) {
  await term.validate();
  for (const record of records.values()) {
    if (
      String(record._id) !== String(term._id) &&
      record.academicYear === term.academicYear &&
      record.season === term.season
    ) {
      const error = new Error('Duplicate term');
      error.code = 11000;
      error.keyValue = { academicYear: term.academicYear, season: term.season };
      throw error;
    }
  }
  term.updatedAt = new Date();
  records.set(String(term._id), term);
  return term;
}

// Create an actual Mongoose document without contacting MongoDB.
Term.create = async function createFixtureTerm(payload) {
  return persistFixtureTerm(new Term({ ...payload, createdAt: new Date() }));
};

// Preserve omitted values while applying the actual validated PATCH service payload.
Term.findByIdAndUpdate = async function updateFixtureTerm(id, update) {
  const previous = records.get(String(id));
  if (!previous) return null;
  return persistFixtureTerm(new Term({ ...previous.toObject(), ...update.$set }));
};

// Listen only on loopback; fixture data disappear when this process ends.
app.listen(5000, '127.0.0.1', function announceFixtureServer() {
  console.log('Disposable term browser QA fixture listening on 127.0.0.1:5000 (no database)');
});
