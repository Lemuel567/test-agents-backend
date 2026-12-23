// Small made-up apps with one flaw in who decides what: [rule, what is wrong, files, the beginning of the line that is reported]

// { 'package.json': … } with these packages
export const uses = (...names) => ({ 'package.json': JSON.stringify({ dependencies: Object.fromEntries(names.map((n) => [n, '^9.0.0'])) }) });

const LOGIN = `const jwt = require('jsonwebtoken');
exports.protect = (req, res, next) => {
  try {
    req.user = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    res.status(401).end();
  }
};
exports.admin = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).end());
`;
const USER = `const { Schema, model } = require('mongoose');
module.exports = model('User', new Schema({ email: { type: String, unique: true }, password: String, otp: String, role: { type: String, enum: ['user', 'admin'] } }));
`;
const ORDER = `const { Schema, model } = require('mongoose');
module.exports = model('Order', new Schema({ isPaid: Boolean, status: String, owner: String, total: Number }));
`;

// A small Express server with logins and these addresses
export const express = (addresses, more = {}) => ({
  ...uses('express', 'jsonwebtoken', 'mongoose', 'bcryptjs', 'express-rate-limit'),
  'server.js': `const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { protect, admin } = require('./auth');
const User = require('./user');
const Order = require('./order');
const app = express();
app.use(express.json());
${addresses}
app.listen(process.env.PORT);
`,
  'auth.js': LOGIN,
  'user.js': USER,
  'order.js': ORDER,
  ...more,
});

export const FLAWED = [
  ['code-in-answer', 'Express sends the code for a new password back', express(`app.post('/forgot-password', rateLimit({ windowMs: 60000, limit: 5 }), async (req, res) => {
  const otp = crypto.randomInt(100000, 999999).toString();
  await User.updateOne({ email: String(req.body.email) }, { otp, otpExpires: Date.now() + 600000 });
  res.json({ message: 'Code sent', otp });
});`), "res.json({ message: 'Code sent', otp });"],
  ['code-in-answer', 'Express sends the token of the reset link back', express(`app.post('/forgot-password', rateLimit({ windowMs: 60000, limit: 5 }), async (req, res) => {
  const resetToken = crypto.randomBytes(20).toString('hex');
  await User.updateOne({ email: String(req.body.email) }, { resetToken, resetTokenExpires: Date.now() + 600000 });
  res.json({ message: 'Link sent', resetToken });
});`), "res.json({ message: 'Link sent', resetToken });"],
  ['code-in-answer', 'NestJS gives the code back from a service', {
    ...uses('@nestjs/common', '@nestjs/core', '@nestjs/jwt', 'typeorm'),
    'src/auth.controller.ts': `import { Body, Controller, Post } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('forgot-password')
  forgot(@Body('email') email: string) {
    return this.auth.forgotPassword(email);
  }
}
`,
    'src/auth.service.ts': `import { Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';

@Injectable()
export class AuthService {
  constructor(private readonly users: UsersRepository) {}

  async forgotPassword(email: string) {
    const otp = randomInt(100000, 999999).toString();
    await this.users.update({ email }, { otp, otpExpires: Date.now() + 600000 });
    return { message: 'Code sent', otp };
  }
}
`,
  }, "return { message: 'Code sent', otp };"],
  ['code-in-answer', 'Fastify sends the whole reset link back', {
    ...uses('fastify'),
    'server.js': `import Fastify from 'fastify';
import { randomBytes } from 'node:crypto';
const app = Fastify();
app.post('/password/forgot', async (request, reply) => {
  const token = randomBytes(24).toString('hex');
  await app.db.query('UPDATE users SET reset_token = $1 WHERE email = $2', [token, request.body.email]);
  return reply.send({ ok: true, resetUrl: \`/password/reset?token=\${token}\` });
});
await app.listen({ port: 3000 });
`,
  }, 'return reply.send({ ok: true, resetUrl:'],
  ['code-in-answer', 'Flask sends the code back', {
    'app.py': `import secrets
from flask import Flask, request, jsonify
app = Flask(__name__)

@app.route('/forgot', methods=['POST'])
def forgot():
    otp = str(secrets.randbelow(900000) + 100000)
    save(request.json['email'], otp)
    return jsonify(message='sent', otp=otp)
`,
  }, "return jsonify(message='sent', otp=otp)"],
  ['code-in-answer', 'FastAPI sends the code back', {
    'main.py': `import secrets
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()

class Forgot(BaseModel):
    email: str

@app.post('/forgot-password')
async def forgot_password(body: Forgot):
    code = secrets.token_hex(3)
    await save_code(body.email, code)
    return {'message': 'sent', 'code': code}
`,
  }, "return {'message': 'sent', 'code': code}"],
  ['code-in-answer', 'plain PHP prints the code', {
    'forgot.php': `<?php
$otp = random_int(100000, 999999);
save_code($_POST['email'], $otp);
echo json_encode(['message' => 'sent', 'otp' => $otp]);
`,
  }, 'echo json_encode('],
  ['code-in-answer', 'Laravel sends the token back', {
    'routes/api.php': `<?php
use App\\Http\\Controllers\\AuthController;
Route::post('/forgot-password', [AuthController::class, 'forgot']);
`,
    'app/Http/Controllers/AuthController.php': `<?php
namespace App\\Http\\Controllers;
class AuthController extends Controller {
  public function forgot(Request $request) {
    $token = Str::random(64);
    DB::table('password_resets')->insert(['email' => $request->email, 'token' => $token, 'created_at' => now()]);
    return response()->json(['message' => 'Mail sent', 'token' => $token]);
  }
}
`,
  }, "return response()->json(['message' => 'Mail sent'"],
  ['code-in-answer', 'Spring sends the code back', {
    'ResetController.java': `package shop;
@RestController
public class ResetController {
  @PostMapping("/forgot")
  public Map<String, String> forgot(@RequestParam String email) {
    String otp = String.valueOf(new SecureRandom().nextInt(900000) + 100000);
    codes.save(new Code(email, otp));
    return Map.of("message", "sent", "otp", otp);
  }
}
`,
  }, 'return Map.of('],
  ['code-in-answer', 'Spring sends a code from a service back', {
    'AuthController.java': `package shop;
@RestController
@RequestMapping("/api/auth")
public class AuthController {
  private final OtpService otpService;
  @PostMapping("/forgot-password")
  public ResponseEntity<?> forgot(@RequestBody ForgotRequest request) {
    String otp = otpService.create(request.getEmail());
    return ResponseEntity.ok(new ApiResponse("Code sent", otp));
  }
}
`,
  }, 'return ResponseEntity.ok(new ApiResponse('],
  ['code-in-answer', 'ASP.NET sends the code back', {
    'ResetController.cs': `[ApiController]
[Route("api/reset")]
public class ResetController : ControllerBase {
  [HttpPost]
  public IActionResult Forgot(string email) {
    var otp = RandomNumberGenerator.GetInt32(100000, 999999).ToString();
    _codes.Save(email, otp);
    return Ok(new { message = "sent", otp });
  }
}
`,
  }, 'return Ok(new { message = "sent", otp });'],
  ['code-in-answer', 'Go sends the code back', {
    'main.go': `package main

func forgot(w http.ResponseWriter, r *http.Request) {
	n, _ := rand.Int(rand.Reader, big.NewInt(900000))
	otp := fmt.Sprint(n.Int64() + 100000)
	save(r.FormValue("email"), otp)
	json.NewEncoder(w).Encode(map[string]string{"message": "sent", "otp": otp})
}

func main() { http.HandleFunc("/forgot", forgot) }
`,
  }, 'json.NewEncoder(w).Encode('],
  ['code-in-answer', 'Gin sends the code back', {
    'main.go': `package main

import "github.com/gin-gonic/gin"

func sendOTP(c *gin.Context) {
	var body ForgotInput
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(400, gin.H{"error": "bad"})
		return
	}
	otp := generateOTP()
	db.Model(&User{}).Where("email = ?", body.Email).Update("otp", otp)
	c.JSON(200, gin.H{"message": "sent", "otp": otp})
}

func main() {
	r := gin.Default()
	r.POST("/send-otp", sendOTP)
	r.Run()
}
`,
  }, 'c.JSON(200, gin.H{"message": "sent", "otp": otp})'],
  ['code-in-answer', 'Rails sends the code back', {
    'app/controllers/resets_controller.rb': `class ResetsController < ApplicationController
  def create
    otp = SecureRandom.random_number(900_000) + 100_000
    Code.create!(email: params[:email], value: otp)
    render json: { message: 'sent', otp: otp }
  end
end
`,
  }, "render json: { message: 'sent', otp: otp }"],
  ['check-fails-open', 'Express goes on inside the catch', express(`function requireAuth(req, res, next) {
  const token = req.headers.authorization;
  if (!token) return res.status(401).end();
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    console.log(err.message);
    next();
  }
}
app.get('/orders', requireAuth, async (req, res) => { res.json(await User.find({ owner: req.user.id })); });`), 'next();'],
  ['check-fails-open', 'Express goes on behind the catch', express(`const protect = async (req, res, next) => {
  try {
    req.user = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
  } catch (err) {
    console.error(err);
  }
  next();
};
app.delete('/users/:id', protect, async (req, res) => { await User.deleteOne({ _id: req.params.id }); res.end(); });`), '} catch (err) {'],
  ['check-fails-open', 'a token check says yes after an error', express(`function isValidToken(token) {
  try {
    jwt.verify(token, process.env.JWT_SECRET);
    return true;
  } catch (e) {
    return true;
  }
}
app.get('/a', (req, res) => { if (!isValidToken(req.query.t)) return res.status(401).end(); res.end(); });`), 'return true;'],
  ['check-fails-open', 'a NestJS guard says yes after an error', {
    ...uses('@nestjs/common', '@nestjs/core', '@nestjs/jwt', 'typeorm'),
    'src/auth.guard.ts': `import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    try {
      request.user = await this.jwt.verifyAsync(request.headers.authorization);
    } catch (error) {
      console.error(error);
      return true;
    }
    return true;
  }
}
`,
  }, 'return true;'],
  ['check-fails-open', 'Koa goes on after a bad token', {
    ...uses('koa', '@koa/router', 'jsonwebtoken'),
    'server.js': `const Koa = require('koa');
const Router = require('@koa/router');
const jwt = require('jsonwebtoken');
const app = new Koa();
const router = new Router();
async function requireLogin(ctx, next) {
  try {
    ctx.state.user = jwt.verify(ctx.cookies.get('token'), process.env.JWT_SECRET);
  } catch (e) {
    console.log('bad token', e.message);
  }
  await next();
}
router.delete('/posts/:id', requireLogin, async (ctx) => { await db.posts.remove(ctx.params.id); ctx.status = 204; });
app.use(router.routes());
app.listen(3000);
`,
  }, '} catch (e) {'],
  ['check-fails-open', 'the callback of jwt.verify only writes the error down', {
    ...uses('express', 'jsonwebtoken'),
    'auth.js': `const jwt = require('jsonwebtoken');
module.exports = function authenticateToken(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.sendStatus(401);
  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) console.log(err);
    req.user = user;
    next();
  });
};
`,
  }, 'jwt.verify(token, process.env.JWT_SECRET, (err, user) => {'],
  ['check-fails-open', 'no return after the refusal', {
    ...uses('express', 'jsonwebtoken'),
    'auth.js': `const jwt = require('jsonwebtoken');
exports.isAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ message: 'Admins only' });
  }
  next();
};
`,
  }, "res.status(403).json({ message: 'Admins only' });"],
  ['check-fails-open', 'no return after a refusal on one line', {
    ...uses('express'),
    'auth.js': `exports.requireLogin = (req, res, next) => {
  if (!req.session.user) res.status(401).send('Log in first');
  next();
};
`,
  }, 'if (!req.session.user) res.status(401)'],
  ['check-fails-open', 'a Python decorator goes on after an error', {
    'app.py': `import functools, jwt, os
from flask import Flask, request, jsonify
app = Flask(__name__)

def login_required(f):
    @functools.wraps(f)
    def wrapper(*args, **kwargs):
        try:
            request.user = jwt.decode(request.headers['Authorization'], os.environ['KEY'], algorithms=['HS256'])
        except Exception:
            pass
        return f(*args, **kwargs)
    return wrapper

@app.route('/orders')
@login_required
def orders():
    return jsonify([])
`,
  }, 'except Exception:'],
  ['check-fails-open', 'a Python token check says yes after an error', {
    'auth.py': `import jwt, os

def is_valid_token(token):
    try:
        jwt.decode(token, os.environ['KEY'], algorithms=['HS256'])
        return True
    except Exception:
        return True
`,
  }, 'return True'],
  ['check-fails-open', 'a Laravel guard goes on after an error', {
    'app/Http/Middleware/VerifyJwt.php': `<?php
class VerifyJwt {
  public function handle($request, Closure $next) {
    try {
      $user = JWTAuth::parseToken()->authenticate();
    } catch (Exception $e) {
      Log::info('bad token');
    }
    return $next($request);
  }
}
`,
  }, '} catch (Exception $e) {'],
  ['check-fails-open', 'a Java filter goes on after an error', {
    'JwtFilter.java': `package shop;
public class JwtFilter extends OncePerRequestFilter {
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws IOException, ServletException {
    try {
      jwt.verify(request.getHeader("Authorization"));
    } catch (Exception e) {
      log.warn("bad token");
    }
    chain.doFilter(request, response);
  }
}
`,
  }, '} catch (Exception e) {'],
  ['check-fails-open', 'a Java token check says yes after an error', {
    'Tokens.java': `package shop;
public class Tokens {
  public boolean isTokenValid(String token) {
    try {
      parser.parseClaimsJws(token);
      return true;
    } catch (Exception e) {
      return true;
    }
  }
}
`,
  }, 'return true;'],
  ['check-fails-open', 'a Kotlin token check says yes after an error', {
    'Tokens.kt': `package shop

class Tokens(private val parser: JwtParser) {
  fun isValidToken(token: String): Boolean {
    return try {
      parser.parseClaimsJws(token)
      true
    } catch (e: Exception) {
      true
    }
  }
}
`,
  }, 'true'],
  ['check-fails-open', 'ASP.NET middleware goes on after an error', {
    'TokenMiddleware.cs': `public class TokenAuthMiddleware {
  private readonly RequestDelegate _next;
  public async Task InvokeAsync(HttpContext context) {
    try {
      context.Items["User"] = _tokens.ValidateToken(context.Request.Headers["Authorization"]);
    } catch (Exception ex) {
      _logger.LogWarning(ex.Message);
    }
    await _next(context);
  }
}
`,
  }, '} catch (Exception ex) {'],
  ['check-fails-open', 'Go middleware has no return after the refusal', {
    'main.go': `package main

func authMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, err := jwt.Parse(r.Header.Get("Authorization"), keyFunc)
		if err != nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
		}
		next.ServeHTTP(w, r)
	})
}
`,
  }, 'if err != nil {'],
  ['check-fails-open', 'a Rails before_action goes on after an error', {
    'app/controllers/application_controller.rb': `class ApplicationController < ActionController::API
  before_action :authenticate_user

  def authenticate_user
    payload = JWT.decode(request.headers['Authorization'], ENV['JWT_SECRET'], true, algorithm: 'HS256')
    @current_user = User.find(payload[0]['id'])
  rescue JWT::DecodeError => e
    Rails.logger.warn(e.message)
  end
end
`,
  }, 'rescue JWT::DecodeError => e'],
  ['check-fails-open', 'a Ruby token check says yes after an error', {
    'app/services/token_check.rb': `class TokenCheck
  def valid_token?(token)
    JWT.decode(token, ENV['JWT_SECRET'], true, algorithm: 'HS256')
    true
  rescue StandardError
    true
  end
end
`,
  }, 'true'],
  ['role-from-browser', 'NestJS takes the role from the form', {
    ...uses('@nestjs/common', '@nestjs/core', '@nestjs/jwt', 'typeorm'),
    'src/auth.controller.ts': `import { Body, Controller, Post } from '@nestjs/common';

@Controller('auth')
export class AuthController {
  constructor(private readonly users: UsersService) {}

  @Post('register')
  async register(@Body() dto: RegisterDto) {
    const hash = await bcrypt.hash(dto.password, 12);
    return this.users.create({ email: dto.email, password: hash, role: dto.role });
  }
}
`,
    'src/role.enum.ts': `export enum Role { User = 'user', Admin = 'admin' }
`,
  }, 'return this.users.create({'],
  ['role-from-browser', 'a Next.js server action takes the role from the form', {
    ...uses('next', 'react'),
    'app/actions.ts': `'use server';
import { db } from '@/lib/db';
import { auth } from '@/auth';

export async function updateProfile(formData: FormData) {
  const session = await auth();
  if (!session) throw new Error('Log in first');
  await db.user.update({ where: { id: session.user.id }, data: { name: String(formData.get('name')), role: String(formData.get('role')) } });
}
`,
    'auth.ts': `export const isAdmin = (user) => user.role === 'admin';
`,
  }, 'await db.user.update({'],
  ['role-from-browser', 'Flask takes the role from the form', {
    'app.py': `from flask import Flask, request, jsonify
app = Flask(__name__)

@app.route('/register', methods=['POST'])
def register():
    data = request.get_json()
    if len(data['password']) < 10:
        return 'short', 400
    user = User(email=data['email'], role=data.get('role', 'user'))
    user.set_password(data['password'])
    db.session.add(user)
    db.session.commit()
    return jsonify(id=user.id)

def is_admin(user):
    return user.role == 'admin'
`,
  }, "user = User(email=data['email'], role="],
  ['role-from-browser', 'FastAPI takes the role from the form', {
    'main.py': `from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()

class SignUp(BaseModel):
    email: str
    password: str
    role: str = 'user'

@app.post('/register')
async def register(body: SignUp):
    user = User(email=body.email, hashed_password=pwd_context.hash(body.password), role=body.role)
    db.add(user)
    db.commit()
    return {'id': user.id}

def is_admin(user):
    return user.role == 'admin'
`,
  }, 'user = User(email=body.email'],
  ['role-from-browser', 'plain PHP takes the role from the form', {
    'register.php': `<?php
session_start();
$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);
if (strlen($_POST['password']) < 10) { exit; }
$stmt = $pdo->prepare('INSERT INTO users (email, password, role) VALUES (?, ?, ?)');
$stmt->execute([$_POST['email'], $hash, $_POST['role']]);
`,
    'admin.php': `<?php
session_start();
if ($_SESSION['role'] !== 'admin') { exit; }
echo 'x';
`,
  }, "$stmt = $pdo->prepare('INSERT INTO users"],
  ['role-from-browser', 'Laravel takes the role from the form', {
    'routes/api.php': `<?php
use App\\Http\\Controllers\\AuthController;
Route::post('/register', [AuthController::class, 'register']);
`,
    'app/Http/Controllers/AuthController.php': `<?php
namespace App\\Http\\Controllers;
class AuthController extends Controller {
  public function register(Request $request) {
    $request->validate(['email' => 'required|email|unique:users', 'password' => 'required|min:8', 'role' => 'required']);
    $user = User::create(['email' => $request->email, 'password' => Hash::make($request->password), 'role' => $request->role]);
    return response()->json(['id' => $user->id], 201);
  }
}
`,
    'app/Http/Middleware/IsAdmin.php': `<?php
class IsAdmin {
  public function handle($request, Closure $next) {
    if ($request->user()->role !== 'admin') { abort(403); }
    return $next($request);
  }
}
`,
  }, '$user = User::create('],
  ['role-from-browser', 'Spring takes the role from the form', {
    'AuthController.java': `package shop;
@RestController
@RequestMapping("/auth")
public class AuthController {
  @PostMapping("/register")
  public Long register(@RequestBody RegisterRequest request) {
    User user = new User();
    user.setEmail(request.getEmail());
    user.setPassword(encoder.encode(request.getPassword()));
    user.setRole(request.getRole());
    return users.save(user).getId();
  }
}
`,
    'Role.java': `package shop;
public enum Role { USER, ADMIN }
`,
    'RegisterRequest.java': `package shop;
public class RegisterRequest {
  @NotBlank private String email;
  @Size(min = 10) private String password;
  private Role role;
}
`,
  }, 'user.setRole(request.getRole());'],
  ['role-from-browser', 'ASP.NET takes the role from the form', {
    'Program.cs': `var app = builder.Build();
app.MapPost("/register", async (RegisterForm form, AppDb db) => {
    var user = new User { Email = form.Email, PasswordHash = BCrypt.Net.BCrypt.HashPassword(form.Password), Role = form.Role };
    db.Users.Add(user);
    await db.SaveChangesAsync();
    return Results.Ok(new { user.Id });
});
static bool IsAdmin(User u) => u.Role == "Admin";
app.Run();
`,
  }, 'var user = new User { Email = form.Email'],
  ['role-from-browser', 'Gin takes the role from the form', {
    'main.go': `package main

import "github.com/gin-gonic/gin"

const RoleAdmin = "admin"

func register(c *gin.Context) {
	var input RegisterInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(400, gin.H{"error": "bad"})
		return
	}
	hash, _ := bcrypt.GenerateFromPassword([]byte(input.Password), 12)
	user := User{Email: input.Email, Password: string(hash), Role: input.Role}
	db.Create(&user)
	c.JSON(201, gin.H{"id": user.ID})
}

func main() {
	r := gin.Default()
	r.POST("/register", register)
	r.Run()
}
`,
  }, 'user := User{Email: input.Email'],
  ['role-from-browser', 'Rails lets the form set the role', {
    'app/controllers/users_controller.rb': `class UsersController < ApplicationController
  def create
    user = User.new(params.require(:user).permit(:email, :password, :role))
    user.save!
    render json: { id: user.id }
  end
end
`,
    'config/routes.rb': `Rails.application.routes.draw do
  resources :users, only: [:create]
end
`,
    'app/models/user.rb': `class User < ApplicationRecord
  has_secure_password
  enum :role, { member: 0, admin: 1 }
  validates :password, length: { minimum: 10 }
end
`,
  }, 'user = User.new(params.require(:user)'],
  ['paid-from-browser', 'Express takes "paid" from the browser', express(`app.put('/orders/:id', async (req, res) => {
  const order = await require('./order').findOne({ _id: req.params.id, owner: req.user.id });
  order.isPaid = req.body.isPaid;
  order.status = req.body.status;
  await order.save();
  res.json(order);
});`, {
    'order.js': `const { Schema, model } = require('mongoose');
module.exports = model('Order', new Schema({ isPaid: Boolean, status: String, owner: String }));
`,
  }), 'order.isPaid = req.body.isPaid;'],
  ['paid-from-browser', 'the pay address of an Express shop asks nobody', express(`app.put('/orders/:id/pay', protect, async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, owner: req.user.id });
  if (!order) return res.status(404).end();
  order.isPaid = true;
  order.paidAt = Date.now();
  order.paymentResult = { id: req.body.id, status: req.body.status };
  await order.save();
  res.json(order);
});`), 'order.isPaid = true;'],
  ['paid-from-browser', 'the page after the payment marks an order as paid', express(`app.get('/success', protect, async (req, res) => {
  await Order.updateOne({ _id: String(req.query.order), owner: req.user.id }, { status: 'paid' });
  res.redirect('/thanks');
});`), 'await Order.updateOne({'],
  ['paid-from-browser', 'a Next.js address marks an order as paid', {
    ...uses('next', 'react', 'next-auth', '@prisma/client'),
    'pages/api/orders/[id]/confirm-payment.js': `import { getServerSession } from 'next-auth';
import prisma from '../../../../lib/prisma';

export default async function handler(req, res) {
  const session = await getServerSession(req, res);
  if (!session) return res.status(401).end();
  const order = await prisma.order.update({ where: { id: req.query.id }, data: { status: 'PAID', paidAt: new Date() } });
  res.json(order);
}
`,
    'lib/prisma.js': `import { PrismaClient } from '@prisma/client';
export default new PrismaClient();
`,
  }, 'const order = await prisma.order.update({'],
  ['paid-from-browser', 'an upgrade without a payment', {
    ...uses('express', 'mongoose'),
    'server.js': `const express = require('express');
const { protect } = require('./auth');
const User = require('./user');
const app = express();
app.use(express.json());
app.post('/upgrade', protect, async (req, res) => {
  await User.findByIdAndUpdate(req.user.id, { isPremium: true });
  res.json({ ok: true });
});
app.listen(3000);
`,
    'auth.js': `exports.protect = (req, res, next) => (req.user ? next() : res.status(401).end());
`,
    'user.js': `module.exports = require('mongoose').model('User', {});
`,
  }, 'await User.findByIdAndUpdate(req.user.id, { isPremium: true });'],
  ['paid-from-browser', 'Flask marks an order as paid', {
    'app.py': `from flask import Flask, request, jsonify
from flask_login import login_required, current_user
app = Flask(__name__)

@app.route('/orders/<int:id>/pay', methods=['POST'])
@login_required
def pay(id):
    order = Order.query.filter_by(id=id, user_id=current_user.id).first_or_404()
    order.is_paid = True
    db.session.commit()
    return jsonify(ok=True)
`,
  }, 'order.is_paid = True'],
  ['paid-from-browser', 'Django marks an order as paid', {
    'views.py': `from django.contrib.auth.decorators import login_required
from django.shortcuts import get_object_or_404, redirect
from .models import Order

@login_required
def payment_done(request, order_id):
    order = get_object_or_404(Order, id=order_id, user=request.user)
    order.paid = True
    order.save()
    return redirect('orders')
`,
    'urls.py': `from django.urls import path
from . import views
urlpatterns = [path('payment/done/<int:order_id>/', views.payment_done)]
`,
  }, 'order.paid = True'],
  ['paid-from-browser', 'plain PHP marks an order as paid', {
    'payment_success.php': `<?php
session_start();
if (!isset($_SESSION['user_id'])) { header('Location: login.php'); exit; }
$stmt = $pdo->prepare("UPDATE orders SET status = 'paid' WHERE id = ? AND user_id = ?");
$stmt->execute([$_GET['order_id'], $_SESSION['user_id']]);
echo 'Thank you';
`,
  }, '$stmt = $pdo->prepare("UPDATE orders SET status = \'paid\''],
  ['paid-from-browser', 'Spring marks an order as paid', {
    'OrderController.java': `package shop;
@RestController
@RequestMapping("/api/orders")
public class OrderController {
  @PutMapping("/{id}/pay")
  public Order pay(@PathVariable Long id, Principal principal) {
    Order order = orders.findByIdAndUserEmail(id, principal.getName()).orElseThrow();
    order.setPaid(true);
    order.setPaidAt(LocalDateTime.now());
    return orders.save(order);
  }
}
`,
  }, 'order.setPaid(true);'],
  ['empty-code-accepted', 'Express compares a code that may be missing', express(`app.post('/verify-otp', rateLimit({ windowMs: 60000, limit: 5 }), async (req, res) => {
  const user = await User.findOne({ email: String(req.body.email) });
  if (!user) return res.status(400).end();
  if (user.otp !== req.body.otp) return res.status(400).json({ message: 'Wrong code' });
  res.json({ ok: true });
});`), 'if (user.otp !== req.body.otp)'],
  ['empty-code-accepted', 'Express searches with a token that may be missing', express(`app.post('/reset', rateLimit({ windowMs: 60000, limit: 5 }), async (req, res) => {
  const user = await User.findOne({ resetToken: req.body.token });
  if (!user || String(req.body.password).length < 10) return res.status(400).end();
  user.password = await bcrypt.hash(String(req.body.password), 12);
  user.resetToken = undefined;
  await user.save();
  res.end();
});`), 'const user = await User.findOne({ resetToken: req.body.token'],
  ['empty-code-accepted', 'Prisma searches with a token that may be missing', {
    ...uses('express', '@prisma/client', 'bcryptjs'),
    'server.js': `const express = require('express');
const app = express();
app.use(express.json());
app.post('/reset-password', async (req, res) => {
  const { token, password } = req.body;
  const user = await prisma.user.findFirst({ where: { resetToken: token } });
  if (!user) return res.status(400).json({ message: 'Invalid link' });
  await prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash(password, 12), resetToken: null } });
  res.json({ ok: true });
});
app.listen(3000);
`,
  }, 'const user = await prisma.user.findFirst({'],
  ['empty-code-accepted', 'Hono compares a code that may be missing', {
    ...uses('hono'),
    'src/index.ts': `import { Hono } from 'hono';
const app = new Hono();
app.post('/auth/verify-code', async (c) => {
  const { email, code } = await c.req.json();
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (!user) return c.json({ error: 'wrong' }, 400);
  if (user.verificationCode !== code) return c.json({ error: 'wrong' }, 400);
  return c.json({ token: await sign({ id: user.id }, c.env.SECRET) });
});
export default app;
`,
  }, 'if (user.verificationCode !== code)'],
  ['empty-code-accepted', 'Flask compares a code that may be missing', {
    'app.py': `from flask import Flask, request, jsonify
app = Flask(__name__)

@app.route('/verify-otp', methods=['POST'])
def verify():
    data = request.get_json()
    user = User.query.filter_by(email=data['email']).first_or_404()
    if user.otp != data.get('otp'):
        return jsonify(error='wrong'), 400
    login_user(user)
    return jsonify(ok=True)
`,
  }, "if user.otp != data.get('otp'):"],
  ['empty-code-accepted', 'Django searches with a token that may be missing', {
    'views.py': `from rest_framework.views import APIView
from rest_framework.response import Response
from .models import User

class ResetPasswordView(APIView):
    permission_classes = []

    def post(self, request):
        user = User.objects.filter(reset_token=request.data.get('token')).first()
        if not user:
            return Response({'error': 'invalid'}, status=400)
        user.set_password(request.data['password'])
        user.save()
        return Response({'ok': True})
`,
    'urls.py': `from django.urls import path
from .views import ResetPasswordView
urlpatterns = [path('reset-password/', ResetPasswordView.as_view())]
`,
  }, 'user = User.objects.filter(reset_token='],
  ['empty-code-accepted', 'Laravel searches with a token that may be missing', {
    'routes/api.php': `<?php
use App\\Http\\Controllers\\AuthController;
Route::post('/reset-password', [AuthController::class, 'reset']);
`,
    'app/Http/Controllers/AuthController.php': `<?php
namespace App\\Http\\Controllers;
class AuthController extends Controller {
  public function reset(Request $request) {
    $user = User::where('reset_token', $request->token)->first();
    if (!$user) { return response()->json(['message' => 'Invalid'], 400); }
    $user->password = Hash::make($request->password);
    $user->save();
    return response()->json(['ok' => true]);
  }
}
`,
  }, "$user = User::where('reset_token', $request->token)"],
  ['empty-code-accepted', 'Rails searches with a token that may be missing', {
    'config/routes.rb': `Rails.application.routes.draw do
  post '/password/reset', to: 'passwords#update'
end
`,
    'app/controllers/passwords_controller.rb': `class PasswordsController < ApplicationController
  def update
    user = User.find_by(reset_token: params[:token])
    return render json: { error: 'invalid' }, status: 400 unless user
    user.update!(password: params[:password], reset_token: nil)
    render json: { ok: true }
  end
end
`,
  }, 'user = User.find_by(reset_token: params[:token])'],
  ['identity-from-browser', 'the owner of an order comes from the browser', express(`app.post('/orders', protect, async (req, res) => {
  const order = await Order.create({ owner: req.body.userId, total: 5 });
  res.json({ id: order.id });
});`), 'const order = await Order.create({ owner: req.body.userId'],
  ['identity-from-browser', 'a header says who is asking', express(`app.get('/orders', async (req, res) => {
  const userId = req.headers['x-user-id'];
  const orders = await Order.find({ owner: String(userId) }).limit(50);
  res.json(orders);
});`), "const userId = req.headers['x-user-id'];"],
  ['identity-from-browser', 'a header makes someone an administrator', express(`app.delete('/users/:id', async (req, res) => {
  if (req.headers['x-role'] !== 'admin') return res.status(403).end();
  await User.deleteOne({ _id: req.params.id });
  res.end();
});`), "if (req.headers['x-role'] !== 'admin')"],
  ['identity-from-browser', 'the browser makes someone an administrator', express(`app.delete('/users/:id', async (req, res) => {
  if (!req.body.isAdmin) return res.status(403).end();
  await User.deleteOne({ _id: req.params.id });
  res.end();
});`), 'if (!req.body.isAdmin)'],
  ['identity-from-browser', 'Flask believes a header', {
    'app.py': `from flask import Flask, request, jsonify
app = Flask(__name__)

@app.route('/invoices')
def invoices():
    user_id = request.headers.get('X-User-Id')
    rows = Invoice.query.filter_by(user_id=user_id).all()
    return jsonify([r.to_dict() for r in rows])
`,
  }, "user_id = request.headers.get('X-User-Id')"],
  ['identity-from-browser', 'Django takes the owner from the form', {
    'views.py': `from django.http import JsonResponse
from django.contrib.auth.decorators import login_required

@login_required
def add_order(request):
    order = Order.objects.create(user_id=request.POST['user_id'], total=5)
    return JsonResponse({'id': order.id})
`,
    'urls.py': `from django.urls import path
from . import views
urlpatterns = [path('orders/', views.add_order)]
`,
  }, "order = Order.objects.create(user_id=request.POST['user_id']"],
  ['identity-from-browser', 'Django REST takes the author from the form', {
    'views.py': `from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from .models import Comment

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def add_comment(request):
    comment = Comment.objects.create(author_id=request.data.get('author_id'), text=request.data['text'])
    return Response({'id': comment.id})
`,
    'urls.py': `from django.urls import path
from . import views
urlpatterns = [path('comments/', views.add_comment)]
`,
  }, "comment = Comment.objects.create(author_id=request.data.get('author_id')"],
  ['identity-from-browser', 'a PHP cookie makes someone an administrator', {
    'admin.php': `<?php
if ($_COOKIE['role'] !== 'admin') { header('Location: login.php'); exit; }
$pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$_POST['id']]);
`,
  }, "if ($_COOKIE['role'] !== 'admin')"],
  ['password-change-no-check', 'Express changes a password without the old one', express(`app.post('/change-password', protect, async (req, res) => {
  if (String(req.body.newPassword).length < 10) return res.status(400).end();
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).end();
  user.password = await bcrypt.hash(String(req.body.newPassword), 12);
  await user.save();
  res.end();
});`), 'user.password = await bcrypt.hash('],
  ['password-change-no-check', 'Flask changes a password without the old one', {
    'app.py': `from flask import Flask, request
from flask_login import login_required, current_user
from werkzeug.security import generate_password_hash
app = Flask(__name__)

@app.route('/change-password', methods=['POST'])
@login_required
def change():
    new = request.form['new_password']
    if len(new) < 10:
        return 'short', 400
    current_user.password = generate_password_hash(new)
    db.session.commit()
    return 'ok'
`,
  }, 'current_user.password = generate_password_hash(new)'],
  ['password-change-no-check', 'ASP.NET changes a password without the old one', {
    'AccountController.cs': `[ApiController]
[Authorize]
[Route("account")]
public class AccountController : ControllerBase {
  [HttpPost("password")]
  public async Task<IActionResult> ChangePassword(ChangePasswordModel model) {
    var user = await _db.Users.FindAsync(User.GetId());
    user.PasswordHash = _hasher.HashPassword(user, model.NewPassword);
    await _db.SaveChangesAsync();
    return Ok();
  }
}
`,
  }, 'user.PasswordHash = _hasher.HashPassword('],
  ['password-change-no-check', 'an MVC controller changes a password without the old one', {
    'AccountController.cs': `[Authorize]
public class AccountController : Controller {
  [HttpPost]
  public IActionResult ChangePassword(string newPassword) {
    var user = _db.Users.First(u => u.Email == User.Identity.Name);
    user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);
    _db.SaveChanges();
    return RedirectToAction("Index");
  }
}
`,
  }, 'user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);'],
  ['short-code', 'a code of four digits', express(`app.post('/forgot-password', rateLimit({ windowMs: 60000, limit: 5 }), async (req, res) => {
  const otp = crypto.randomInt(1000, 9999);
  await User.updateOne({ email: String(req.body.email) }, { otp, otpExpires: Date.now() + 600000 });
  res.json({ message: 'Code sent' });
});`), 'const otp = crypto.randomInt(1000, 9999);'],
  ['short-code', 'a PHP code of four digits', {
    'forgot.php': `<?php
session_start();
$otp = rand(1000, 9999);
$_SESSION['otp'] = $otp;
mail($_POST['email'], 'Your code', "Code: $otp");
`,
  }, '$otp = rand(1000, 9999);'],
  ['loose-secret-check', 'PHP compares a hash with ==', {
    'login.php': `<?php
$user = find($_POST['email']);
if (md5($_POST['password']) == $user['password']) {
  $_SESSION['id'] = $user['id'];
}
`,
  }, "if (md5($_POST['password']) == $user['password']) {"],
  ['loose-secret-check', 'PHP compares a token with ==', {
    'reset.php': `<?php
$row = find($_GET['id']);
if ($_GET['token'] == $row['reset_token']) {
  show_form();
}
`,
  }, "if ($_GET['token'] == $row['reset_token']) {"],
  ['secret-compared-plainly', 'Express compares a signature with !==', express(`app.post('/webhook', (req, res) => {
  const expected = crypto.createHmac('sha256', process.env.HOOK_SECRET).update(JSON.stringify(req.body)).digest('hex');
  if (expected !== req.headers['x-signature']) return res.status(401).end();
  res.end();
});`), "if (expected !== req.headers['x-signature'])"],
  ['secret-compared-plainly', 'Flask compares a signature with !=', {
    'app.py': `import hmac, hashlib, os
from flask import Flask, request, abort
app = Flask(__name__)

@app.route('/hook', methods=['POST'])
def hook():
    good = hmac.new(os.environ['K'].encode(), request.data, hashlib.sha256).hexdigest()
    if good != request.headers.get('X-Signature'):
        abort(401)
    return 'ok'
`,
  }, "if good != request.headers.get('X-Signature'):"],
  ['secret-compared-plainly', 'Go compares a signature with !=', {
    'main.go': `package main

func hook(w http.ResponseWriter, r *http.Request) {
	mac := hmac.New(sha256.New, key)
	body, _ := io.ReadAll(r.Body)
	mac.Write(body)
	if hex.EncodeToString(mac.Sum(nil)) != r.Header.Get("X-Signature") {
		http.Error(w, "no", 401)
		return
	}
}

func main() { http.HandleFunc("/hook", hook) }
`,
  }, 'if hex.EncodeToString(mac.Sum(nil)) != r.Header.Get('],
  ['used-twice-at-once', 'a coupon is looked at first and used up later', express(`app.post('/coupon', async (req, res) => {
  const Coupon = require('./coupon');
  const coupon = await Coupon.findOne({ code: String(req.body.code) });
  if (coupon.used) return res.status(400).end();
  const cart = await require('./cart').findOne({ owner: req.user.id });
  cart.total -= coupon.amount;
  await cart.save();
  coupon.used = true;
  await coupon.save();
  res.json(cart);
});`, {
    'coupon.js': `const { Schema, model } = require('mongoose');
module.exports = model('Coupon', new Schema({ code: String, used: Boolean, amount: Number }));
`,
    'cart.js': `const { Schema, model } = require('mongoose');
module.exports = model('Cart', new Schema({ total: Number, owner: String }));
`,
  }), 'coupon.used = true;'],
  ['personal-answer-cached', 'personal data may be kept by others', express(`app.get('/me', async (req, res) => {
  const user = await User.findById(req.user.id).select('email');
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(user);
});`), "res.set('Cache-Control', 'public, max-age=3600');"],
  ['token-in-redirect', 'a login token in an address', express(`app.get('/auth/callback', async (req, res) => {
  const token = require('jsonwebtoken').sign({ id: 1 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  res.redirect(process.env.APP + '/welcome?token=' + token);
});`), "res.redirect(process.env.APP + '/welcome?token=' + token);"],
  ['mail-html-from-input', 'a message from a visitor in the HTML of an email', express(`app.post('/contact', rateLimit({ windowMs: 60000, limit: 5 }), async (req, res) => {
  await require('./mail').sendMail({ to: process.env.OWNER, subject: 'New message', html: '<p>' + req.body.message + '</p>' });
  res.end();
});`), "await require('./mail').sendMail({"],
  ['csv-formula', 'names from visitors in an exported table', express(`app.get('/export', protect, admin, async (req, res) => {
  const users = await User.find().select('name email').limit(1000);
  res.setHeader('Content-Type', 'text/csv');
  res.send(users.map((u) => u.name + ',' + u.email).join('\\n'));
});`), "res.setHeader('Content-Type', 'text/csv');"],
  ['page-size-open', 'the browser says how many orders it wants', express(`app.get('/orders', protect, async (req, res) => {
  const orders = await Order.find({ owner: req.user.id }).limit(Number(req.query.limit));
  res.json(orders);
});`), 'const orders = await Order.find({ owner: req.user.id }).limit('],
  ['table-open-to-all', 'a Supabase table without row level security', {
    ...uses('next', 'react', '@supabase/supabase-js'),
    'supabase/migrations/001_init.sql': `create table public.profiles (
  id uuid primary key references auth.users,
  phone text
);
`,
    'src/db.ts': `import { createClient } from '@supabase/supabase-js';
export const db = createClient(process.env.NEXT_PUBLIC_URL!, process.env.NEXT_PUBLIC_ANON_KEY!);
`,
  }, 'create table public.profiles ('],
  ['table-open-to-all', 'a Supabase rule that lets everyone do everything', {
    ...uses('next', 'react', '@supabase/supabase-js'),
    'supabase/migrations/001_init.sql': `create table public.profiles (
  id uuid primary key references auth.users,
  phone text
);
alter table public.profiles enable row level security;
create policy "all" on public.profiles for all using (true) with check (true);
`,
  }, 'create policy "all" on public.profiles'],
  ['no-login-check', 'a server action without a login check', {
    ...uses('next', 'react', '@supabase/supabase-js'),
    'app/actions.ts': `'use server';
import { db } from '@/lib/db';

export async function deleteUser(id: string) {
  await db.user.delete({ where: { id } });
}
`,
    'lib/db.ts': `import { PrismaClient } from '@prisma/client';
export const db = new PrismaClient();
`,
    'lib/auth.ts': `import { cookies } from 'next/headers';
export async function getSession() { return (await cookies()).get('session'); }
`,
  }, 'export async function deleteUser(id: string) {'],
  ['no-login-check', 'a public tRPC procedure that deletes', {
    ...uses('next', 'react', '@supabase/supabase-js'),
    'server/router.ts': `import { z } from 'zod';
import { publicProcedure, protectedProcedure, router } from './trpc';
export const users = router({
  remove: publicProcedure.input(z.object({ id: z.string() })).mutation(({ ctx, input }) => ctx.db.user.delete({ where: { id: input.id } })),
  me: protectedProcedure.query(({ ctx }) => ctx.user),
});
`,
  }, 'remove: publicProcedure.input('],
  ['no-login-check', 'a Firebase function without a login check', {
    ...uses('firebase-functions', 'firebase-admin'),
    'functions/index.js': `const { onCall } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');
exports.removeUser = onCall(async (request) => {
  await getFirestore().collection('users').doc(request.data.id).delete();
  return { ok: true };
});
`,
  }, 'exports.removeUser = onCall(async (request) => {'],
];
