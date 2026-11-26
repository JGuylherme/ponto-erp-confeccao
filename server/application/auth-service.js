import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const SESSION_DURATION = 1000 * 60 * 60 * 12;
const digest = (token) => createHash("sha256").update(token).digest("hex");

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${key}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = String(stored).split(":");
  if (!salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export class AuthService {
  constructor(database) {
    this.database = database;
  }

  ensureInitialOwner() {
    const email = process.env.OWNER_EMAIL?.trim();
    const password = process.env.OWNER_PASSWORD;
    const name = process.env.OWNER_NAME?.trim() || "Proprietário";
    if (!email || !password) return false;
    if (password.length < 12)
      throw new Error("OWNER_PASSWORD deve ter pelo menos 12 caracteres.");
    const exists = this.database
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email);
    if (!exists)
      this.database
        .prepare(
          "INSERT INTO users (id,name,email,password_hash,role) VALUES (lower(hex(randomblob(16))),?,?,?,?)",
        )
        .run(name, email, hashPassword(password), "owner");
    return true;
  }

  registerCompany({ companyName, name, email, password }) {
    const create = this.database.transaction(() => {
      const companyId = randomUUID();
      const userId = randomUUID();
      this.database
        .prepare("INSERT INTO companies (id, name) VALUES (?, ?)")
        .run(companyId, companyName.trim());
      this.database
        .prepare(
          "INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES (?,?,?,?,?,?)",
        )
        .run(
          userId,
          name.trim(),
          email.trim().toLowerCase(),
          hashPassword(password),
          "owner",
          companyId,
        );
      this.database
        .prepare(
          "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
        )
        .run(randomUUID(), companyId, userId, "created", "company", companyId);
      return userId;
    });
    return create();
  }

  login(email, password) {
    const user = this.database
      .prepare(
        "SELECT users.id,users.name,users.email,users.password_hash,users.role,users.active,users.company_id,companies.name AS company_name FROM users LEFT JOIN companies ON companies.id = users.company_id WHERE users.email = ? COLLATE NOCASE",
      )
      .get(email);
    if (!user || !user.active || !verifyPassword(password, user.password_hash))
      return null;
    const token = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + SESSION_DURATION;
    this.database
      .prepare(
        "INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
      )
      .run(digest(token), user.id, expiresAt);
    return { token, expiresAt, user: this.#publicUser(user) };
  }

  session(token) {
    if (!token) return null;
    const hash = digest(token);
    const row = this.database
      .prepare(
        "SELECT users.id,users.name,users.email,users.role,users.active,users.company_id,companies.name AS company_name,sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id LEFT JOIN companies ON companies.id = users.company_id WHERE sessions.token_hash = ?",
      )
      .get(hash);
    if (!row || !row.active || row.expires_at < Date.now()) {
      this.database
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .run(hash);
      return null;
    }
    return this.#publicUser(row);
  }

  logout(token) {
    if (token)
      this.database
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .run(digest(token));
  }

  changePassword(userId, companyId, currentPassword, newPassword) {
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      newPassword.length < 12 ||
      newPassword.length > 256
    ) {
      const error = new Error(
        "A nova senha deve ter entre 12 e 256 caracteres.",
      );
      error.status = 400;
      throw error;
    }
    const user = this.database
      .prepare(
        "SELECT id, password_hash, active FROM users WHERE id = ? AND company_id = ?",
      )
      .get(userId, companyId);
    if (!user || !user.active || !verifyPassword(currentPassword, user.password_hash)) {
      const error = new Error("Senha atual incorreta.");
      error.status = 401;
      throw error;
    }
    this.database.transaction(() => {
      this.database
        .prepare("UPDATE users SET password_hash = ? WHERE id = ? AND company_id = ?")
        .run(hashPassword(newPassword), userId, companyId);
      this.database
        .prepare(
          "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
        )
        .run(randomUUID(), companyId, userId, "password.changed", "user", userId);
    })();
    return true;
  }

  #publicUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      companyId: user.company_id ?? "default",
      companyName: user.company_name ?? "Minha confecção",
    };
  }
}
