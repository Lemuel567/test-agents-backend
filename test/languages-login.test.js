// Passwords, login tokens, cookies and what apps give away in Java, Kotlin, C#, Go and Ruby.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/others.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';
import { APPS } from './small-apps.js';

// rule → [language, flawed code, clean code, more code in both]
const CASES = {
  'plain-text-password': [
    ['Java', 'User user = users.findByEmail(q);\nif (user.getPassword().equals(form.getPassword())) return "ok";\nreturn "no";', 'User user = users.findByEmail(q);\nif (encoder.matches(form.getPassword(), user.getPassword())) return "ok";\nreturn "no";'],
    ['Java', 'return db.queryForList("SELECT * FROM users WHERE email = ? AND password = ?", q, password);', 'return db.queryForList("SELECT * FROM users WHERE email = ?", q);'],
    ['Kotlin', 'val user = users.findByEmail(q)\nreturn user.password == password', 'val user = users.findByEmail(q)\nreturn encoder.matches(password, user.password)'],
    ['C#', 'var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == q);\nif (user != null && user.Password == model.Password) return Ok();\nreturn Unauthorized();', 'var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == q);\nif (user != null && BCrypt.Verify(model.Password, user.Password)) return Ok();\nreturn Unauthorized();'],
    ['Go', 'user := findUser(q)\nif user.Password != r.FormValue("password") {\n    http.Error(w, "no", 401)\n}', 'user := findUser(q)\nif bcrypt.CompareHashAndPassword(user.Password, []byte(r.FormValue("password"))) != nil {\n    http.Error(w, "no", 401)\n}'],
    ['Ruby', 'user = User.find_by(email: q)\nhead :ok if user && user.password == params[:password]', 'user = User.find_by(email: q)\nhead :ok if user&.authenticate(params[:password])'],
    ['Ruby', 'user = User.find_by(email: q, password: params[:password])\nhead :ok if user', 'user = User.find_by(email: q)\nhead :ok if user'],
  ],
  'hardcoded-login': [
    ['Java', 'if (q.equals("boss") && password.equals("Summer-42-x")) return "ok";\nreturn "no";', 'if (password.equals("")) return "Fill in a password";\nreturn "no";'],
    ['Kotlin', 'if (q == "boss" && password == "Summer-42-x") return "ok"\nreturn "no"', 'if (password == "") return "Fill in a password"\nreturn "no"'],
    ['C#', 'if (q == "boss" && password == "Summer-42-x") return Ok();\nreturn Unauthorized();', 'if (password == "") return BadRequest();\nreturn Unauthorized();'],
    ['Go', 'if q == "boss" && r.FormValue("password") == "Summer-42-x" {\n    fmt.Fprint(w, "ok")\n}', 'if r.FormValue("password") == "" {\n    http.Error(w, "Fill in a password", 400)\n}'],
    ['Ruby', 'head :ok if q == "boss" && params[:password] == "Summer-42-x"', 'head :bad_request if params[:password] == ""'],
  ],
  'fast-password-hash': [
    ['Java', 'byte[] hash = MessageDigest.getInstance("SHA-256").digest(password.getBytes());\nreturn users.findByHash(hash);', 'byte[] sum = MessageDigest.getInstance("SHA-256").digest(file.getBytes());\nreturn items.findBySum(sum);'],
    ['Kotlin', 'val hash = MessageDigest.getInstance("MD5").digest(password.toByteArray())\nreturn users.findByHash(hash)', 'return users.findByHash(encoder.encode(password))'],
    ['C#', 'var hash = SHA256.HashData(Encoding.UTF8.GetBytes(model.Password));\nreturn Ok(hash);', 'var hash = Rfc2898DeriveBytes.Pbkdf2(model.Password, salt, 600000, HashAlgorithmName.SHA256, 32);\nreturn Ok();'],
    ['Go', 'sum := sha256.Sum256([]byte(r.FormValue("password")))\nsave(sum)', 'hash, err := bcrypt.GenerateFromPassword([]byte(r.FormValue("password")), 12)\nshow(w, hash, err)'],
    ['Ruby', '@hash = Digest::SHA256.hexdigest(params[:password])', '@hash = BCrypt::Password.create(params[:password])'],
  ],
  'weak-login-cookie': [
    ['Java', 'Cookie cookie = new Cookie("session_token", token);\nresponse.addCookie(cookie);\nreturn "ok";', 'Cookie cookie = new Cookie("session_token", token);\ncookie.setHttpOnly(true);\ncookie.setSecure(true);\nresponse.addCookie(cookie);\nreturn "ok";'],
    ['Kotlin', 'val cookie = Cookie("session_token", token)\nresponse.addCookie(cookie)\nreturn "ok"', 'val cookie = Cookie("session_token", token)\ncookie.isHttpOnly = true\ncookie.secure = true\nresponse.addCookie(cookie)\nreturn "ok"'],
    ['C#', 'Response.Cookies.Append("session_token", token);\nreturn Ok();', 'Response.Cookies.Append("session_token", token, new CookieOptions { HttpOnly = true, Secure = true });\nreturn Ok();'],
    ['Go', 'http.SetCookie(w, &http.Cookie{Name: "session_token", Value: token})', 'http.SetCookie(w, &http.Cookie{Name: "session_token", Value: token, HttpOnly: true, Secure: true})'],
  ],
  'login-cookie-not-signed': [
    ['Java', 'response.addCookie(new Cookie("role", user.getRole()));\nreturn "ok";', 'response.addCookie(new Cookie("theme", q));\nreturn "ok";'],
    ['C#', 'Response.Cookies.Append("role", user.Role);\nreturn Ok();', 'Response.Cookies.Append("theme", q);\nreturn Ok();'],
    ['Go', 'http.SetCookie(w, &http.Cookie{Name: "role", Value: user.Role, HttpOnly: true, Secure: true})', 'http.SetCookie(w, &http.Cookie{Name: "theme", Value: q})'],
    ['Ruby', 'cookies[:user_id] = user.id', 'cookies.signed[:user_id] = user.id'],
  ],
  'jwt-no-expiry': [
    ['Java', 'return Jwts.builder().subject(q).signWith(key).compact();', 'return Jwts.builder().subject(q).expiration(inOneHour()).signWith(key).compact();'],
    ['Java', 'return JWT.create().withSubject(q).sign(algorithm);', 'return JWT.create().withSubject(q).withExpiresAt(inOneHour()).sign(algorithm);'],
    ['C#', 'var token = new JwtSecurityToken(issuer, audience, claims, signingCredentials: credentials);\nreturn Ok(token);', 'var token = new JwtSecurityToken(issuer, audience, claims, expires: DateTime.UtcNow.AddHours(1), signingCredentials: credentials);\nreturn Ok(token);'],
    ['Go', 'token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": q})\nsigned, err := token.SignedString(key)\nshow(w, signed, err)', 'token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": q, "exp": time.Now().Add(time.Hour).Unix()})\nsigned, err := token.SignedString(key)\nshow(w, signed, err)'],
    ['Ruby', 'render json: { token: JWT.encode({ sub: q }, key, "HS256") }', 'render json: { token: JWT.encode({ sub: q, exp: 1.hour.from_now.to_i }, key, "HS256") }'],
  ],
  'jwt-not-verified': [
    ['Java', 'return users.findByName(JWT.decode(token).getSubject());', 'return users.findByName(JWT.require(algorithm).build().verify(token).getSubject());'],
    ['C#', 'return Ok(new JwtSecurityTokenHandler().ReadJwtToken(token).Subject);', 'return Ok(new JwtSecurityTokenHandler().ValidateToken(token, parameters, out _));'],
    ['Go', 'token, _, err := new(jwt.Parser).ParseUnverified(q, claims)\nshow(w, token, err)', 'token, err := jwt.Parse(q, keyFor)\nshow(w, token, err)'],
    ['Ruby', '@claims = JWT.decode(q, nil, false)', '@claims = JWT.decode(q, key, true, algorithm: "HS256")'],
  ],
  'default-secret': [
    ['Java', 'String secret = System.getenv().getOrDefault("JWT_SECRET", "change-me-now");\nreturn sign(q, secret);', 'String region = System.getenv().getOrDefault("REGION", "europe");\nreturn sign(q, region);'],
    ['Kotlin', 'val secret = System.getenv("JWT_SECRET") ?: "change-me-now"\nreturn sign(q, secret)', 'val secret = System.getenv("JWT_SECRET") ?: error("JWT_SECRET is missing")\nreturn sign(q, secret)'],
    ['C#', 'var secret = _config["Jwt:Secret"] ?? "change-me-now";\nreturn Ok(Sign(q, secret));', 'var secret = _config["Jwt:Secret"] ?? throw new InvalidOperationException("Jwt:Secret is missing");\nreturn Ok(Sign(q, secret));'],
    ['Go', 'secret := os.Getenv("JWT_SECRET")\nif secret == "" {\n    secret = "change-me-now"\n}\nsign(w, q, secret)', 'secret := os.Getenv("JWT_SECRET")\nif secret == "" {\n    log.Fatal("JWT_SECRET is missing")\n}\nsign(w, q, secret)'],
    ['Ruby', 'secret = ENV["JWT_SECRET"] || "change-me-now"\nrender json: sign(q, secret)', 'secret = ENV.fetch("JWT_SECRET")\nrender json: sign(q, secret)'],
  ],
  'personal-data-in-logs': [
    ['Java', 'log.info("Login of {} with {}", q, user.getPassword());\nreturn "ok";', 'log.info("Login of user {}", user.getId());\nreturn "ok";'],
    ['Kotlin', 'log.info("Login with $password")\nreturn "ok"', 'log.info("Wrong password for user ${user.id}")\nreturn "ok"'],
    ['C#', '_logger.LogInformation("Login with {Password}", model.Password);\nreturn Ok();', '_logger.LogInformation("Login of user {Id}", user.Id);\nreturn Ok();'],
    ['Go', 'log.Printf("login of %s with %s", q, form.Password)', 'log.Printf("login of user %d", user.ID)'],
    ['Ruby', 'Rails.logger.info("Login with #{params[:password]}")', 'Rails.logger.info("Login of user #{user.id}")'],
  ],
  'error-details-leak': [
    ['Java', 'try {\n  return items.search(q);\n} catch (Exception e) {\n  return "Failed: " + e.getMessage();\n}', 'try {\n  return items.search(q);\n} catch (Exception e) {\n  log.error("Search failed", e);\n  return "Something went wrong";\n}'],
    ['Kotlin', 'try {\n  return items.search(q)\n} catch (e: Exception) {\n  return "Failed: ${e.message}"\n}', 'try {\n  return items.search(q)\n} catch (e: Exception) {\n  log.error("Search failed", e)\n  return "Something went wrong"\n}'],
    ['C#', 'try {\n  return Ok(Search(q));\n} catch (Exception e) {\n  return StatusCode(500, e.ToString());\n}', 'try {\n  return Ok(Search(q));\n} catch (Exception e) {\n  _logger.LogError(e, "Search failed");\n  return StatusCode(500);\n}'],
    ['Go', 'found, err := search(q)\nif err != nil {\n    http.Error(w, err.Error(), http.StatusInternalServerError)\n    return\n}\nshow(w, found, nil)', 'found, err := search(q)\nif err != nil {\n    log.Printf("search failed: %v", err)\n    http.Error(w, "Something went wrong", http.StatusInternalServerError)\n    return\n}\nshow(w, found, nil)'],
    ['Ruby', 'begin\n  @items = search(q)\nrescue => e\n  render plain: e.message, status: 500\nend', 'begin\n  @items = search(q)\nrescue => e\n  Rails.logger.error(e)\n  render plain: "Something went wrong", status: 500\nend'],
  ],
  'mass-assignment': [
    ['Ruby', 'User.create(params[:user])\nhead :ok', 'User.create(params.require(:user).permit(:name, :email))\nhead :ok'],
    ['Ruby', 'User.create(params.require(:user).permit!)\nhead :ok', 'User.create(params.permit(:name))\nhead :ok'],
  ],
  'upload-unrestricted': [
    ['Java', 'MultipartFile file = form.getFile();\nfile.getOriginalFilename();\nfile.transferTo(new File(folder, UUID.randomUUID().toString()));\nreturn "ok";', 'MultipartFile file = form.getFile();\nfile.getOriginalFilename();\nif (!ALLOWED.contains(file.getContentType())) return "This type of file is not allowed";\nfile.transferTo(new File(folder, UUID.randomUUID().toString()));\nreturn "ok";'],
    ['Go', 'file, _, err := r.FormFile("photo")\nif err != nil {\n    return\n}\nout, err := os.Create(newName())\nif err != nil {\n    return\n}\ndefer out.Close()\nio.Copy(out, file)', 'file, header, err := r.FormFile("photo")\nif err != nil || !allowed[filepath.Ext(header.Filename)] {\n    return\n}\nout, err := os.Create(newName())\nif err != nil {\n    return\n}\ndefer out.Close()\nio.Copy(out, file)'],
    ['Ruby', 'file = params[:photo]\nname = file.original_filename\nFile.binwrite(new_place(name), file.read)', 'file = params[:photo]\nreturn head(:bad_request) unless %w[image/png image/jpeg].include?(file.content_type)\nname = file.original_filename\nFile.binwrite(new_place(name), file.read)'],
  ],
  'login-reveals-users': [
    ['Java', 'return "ok";', 'return "ok";', '  @PostMapping("/login")\n  public Object login(@RequestParam String email, @RequestParam String password) {\n    User user = users.findByEmail(email);\n    if (user == null) return "WORD";\n    if (!encoder.matches(password, user.getPassword())) return "Email or password is wrong";\n    return "ok";\n  }', ['No user with this email', 'Email or password is wrong']],
    ['C#', 'return Ok();', 'return Ok();', '  [HttpPost("/login")]\n  public IActionResult Login(string email, string password) {\n    var user = _users.Find(email);\n    if (user == null) return Unauthorized("WORD");\n    return Ok();\n  }', ['User does not exist', 'Email or password is wrong']],
    ['Go', 'fmt.Fprint(w, "ok")', 'fmt.Fprint(w, "ok")', 'func login(w http.ResponseWriter, r *http.Request) {\n\tuser, ok := find(r.FormValue("email"))\n\tif !ok {\n\t\thttp.Error(w, "WORD", http.StatusUnauthorized)\n\t\treturn\n\t}\n\tstart(w, user)\n}', ['user not found', 'email or password is wrong']],
    ['Ruby', 'head :ok', 'head :ok', '  def login\n    user = User.find_by(email: params[:email])\n    return render json: { error: "WORD" }, status: 401 unless user\n    head :ok\n  end', ['No account with this email', 'Email or password is wrong']],
  ],
};

for (const [rule, list] of Object.entries(CASES)) {
  list.forEach(([lang, flawed, clean, more = '', words = ['', '']], i) => {
    test(`${rule} in ${lang} (${i + 1})`, async () => {
      const bad = await runCheck(check, makeProject(APPS[lang](flawed, more.replace('WORD', words[0])), { pkg: null }));
      assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
      const good = await runCheck(check, makeProject(APPS[lang](clean, more.replace('WORD', words[1])), { pkg: null }));
      assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
    });
  });
}

// What is written in one file and does harm in another.
const TWO_FILES = [
  ['whole-user-sent', 'Java', {
    'src/main/java/shop/User.java': '@Entity\npublic class User {\n  @Id private Long id;\n  private String email;\n  HIDDEN private String password;\n  public String getEmail() { return email; }\n}',
    'src/main/java/shop/UserController.java': '@RestController\npublic class UserController {\n  @GetMapping("/users/{id}")\n  public User show(@PathVariable Long id) {\n    return users.findById(id).orElseThrow();\n  }\n}',
  }, '@JsonIgnore'],
  ['whole-user-sent', 'C#', {
    'Models/User.cs': 'public class User {\n  public int Id { get; set; }\n  public string Email { get; set; }\n  HIDDEN public string PasswordHash { get; set; }\n}',
    'Data/ShopContext.cs': 'public class ShopContext : DbContext {\n  public DbSet<User> Users { get; set; }\n}',
    'Controllers/UsersController.cs': '[ApiController]\n[Route("users")]\npublic class UsersController : ControllerBase {\n  private readonly ShopContext _context;\n  [HttpGet("{id}")]\n  public async Task<ActionResult<User>> Show(int id) {\n    var user = await _context.Users.FindAsync(id);\n    if (user == null) return NotFound();\n    return Ok(user);\n  }\n}',
  }, '[JsonIgnore]'],
  ['whole-user-sent', 'Go', {
    'user.go': 'package main\n\ntype User struct {\n\tID int `json:"id"`\n\tEmail string `json:"email"`\n\tPassword string `json:"HIDDEN"`\n}\n',
    'main.go': 'package main\n\nfunc show(w http.ResponseWriter, r *http.Request) {\n\tvar user User\n\tif err := db.First(&user, r.PathValue("id")).Error; err != nil {\n\t\thttp.NotFound(w, r)\n\t\treturn\n\t}\n\tjson.NewEncoder(w).Encode(user)\n}\n\nfunc main() {\n\thttp.HandleFunc("GET /users/{id}", show)\n\thttp.ListenAndServe(":8080", nil)\n}\n',
  }, '-', 'password'],
  ['mass-assignment', 'Java', {
    'src/main/java/shop/User.java': '@Entity\npublic class User {\n  @Id private Long id;\n  private String email;\n  HIDDEN private String role;\n}',
    'src/main/java/shop/UserController.java': '@RestController\npublic class UserController {\n  @PostMapping("/users")\n  public String add(@RequestBody User user) {\n    users.save(user);\n    return "ok";\n  }\n}',
  }, '@JsonProperty(access = JsonProperty.Access.READ_ONLY)'],
  ['mass-assignment', 'C#', {
    'Models/User.cs': 'public class User {\n  public int Id { get; set; }\n  public string Email { get; set; }\n  HIDDEN public bool IsAdmin { get; set; }\n}',
    'Data/ShopContext.cs': 'public class ShopContext : DbContext {\n  public DbSet<User> Users { get; set; }\n}',
    'Controllers/UsersController.cs': '[ApiController]\n[Route("users")]\npublic class UsersController : ControllerBase {\n  private readonly ShopContext _context;\n  [HttpPost]\n  public async Task<IActionResult> Add(User user) {\n    _context.Users.Add(user);\n    await _context.SaveChangesAsync();\n    return Ok();\n  }\n}',
  }, '[JsonIgnore]'],
  ['mass-assignment', 'Go', {
    'user.go': 'package main\n\ntype User struct {\n\tID int `json:"id"`\n\tEmail string `json:"email"`\n\tRole string `json:"HIDDEN"`\n}\n',
    'main.go': 'package main\n\nfunc add(w http.ResponseWriter, r *http.Request) {\n\tvar user User\n\tif err := json.NewDecoder(r.Body).Decode(&user); err != nil {\n\t\treturn\n\t}\n\tif err := db.Create(&user).Error; err != nil {\n\t\treturn\n\t}\n}\n\nfunc main() {\n\thttp.HandleFunc("POST /users", add)\n\thttp.ListenAndServe(":8080", nil)\n}\n',
  }, '-', 'role'],
  ['hardcoded-secret', 'Go', { 'main.go': 'package main\n\nHIDDEN\n\nfunc main() {}\n' }, 'var jwtSecret = os.Getenv("JWT_SECRET")', 'const jwtSecret = "corner-shop-secret"'],
  ['predictable-token', 'Java', { 'src/main/java/shop/Reset.java': 'class Reset {\n  String make() {\n    String resetToken = HIDDEN;\n    return resetToken;\n  }\n}\n' }, 'Base64.getUrlEncoder().encodeToString(bytesFrom(new SecureRandom()))', 'String.valueOf(new Random().nextInt(999999))'],
  ['default-secret', 'Java', { 'src/main/java/shop/Tokens.java': 'class Tokens {\n  @Value("HIDDEN")\n  private String secret;\n}\n' }, '${app.jwt-secret}', '${app.jwt-secret:corner-shop-secret-9}'],
  ['login-reveals-users', 'Java', {
    'src/main/java/shop/Messages.java': 'public class Messages {\n  public static final String NOBODY = "HIDDEN";\n}',
    'src/main/java/shop/Codes.java': '@Service\npublic class Codes {\n  public Answer send(ForgotPasswordRequest form) {\n    User user = users.findByEmail(form.getEmail());\n    if (user == null) return new Answer(Messages.NOBODY, 404);\n    return new Answer("ok", 200);\n  }\n}',
  }, 'If there is an account, an email is on its way', 'This email is not registered'],
];
for (const [rule, lang, files, hidden, open = ''] of TWO_FILES) {
  test(`${rule} in ${lang}, over the whole app`, async () => {
    const app = (word) => makeProject(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, text.replace('HIDDEN', () => word)])), { pkg: null });
    const bad = await runCheck(check, app(open));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, app(hidden));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}
