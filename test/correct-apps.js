// Small made-up apps that do the same things in the right way. None of the checks on who decides what may report anything here: [what it does, files]
import { express, uses } from './flawed-apps.js';

export const CORRECT = [
  ['the reset link goes into an email and not into the answer', express(`app.post('/forgotPassword', async (req, res, next) => {
  const user = await User.findOne({ email: String(req.body.email) });
  if (!user) return res.json({ status: 'success' });
  const resetToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
  user.passwordResetExpires = Date.now() + 10 * 60 * 1000;
  await user.save();
  const resetURL = \`\${process.env.APP}/resetPassword/\${resetToken}\`;
  try {
    await sendEmail({ to: user.email, subject: 'Your password reset token (valid for 10 min)', message: resetURL });
    res.status(200).json({ status: 'success', message: 'Token sent to email!' });
  } catch (err) {
    user.passwordResetToken = undefined;
    await user.save();
    res.status(500).end();
  }
});`)],
  ['the last step of a reset logs the person in', express(`app.patch('/resetPassword/:token', async (req, res) => {
  const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
  const user = await User.findOne({ passwordResetToken: hashedToken, passwordResetExpires: { $gt: Date.now() } });
  if (!user) return res.status(400).end();
  user.password = await bcrypt.hash(String(req.body.password), 12);
  user.passwordResetToken = undefined;
  await user.save();
  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1d' });
  res.status(200).json({ status: 'success', token });
});`)],
  ['the token is part of the address, so it cannot be missing', express(`app.patch('/resetPassword/:token', async (req, res) => {
  const user = await User.findOne({ passwordResetToken: req.params.token });
  if (!user) return res.status(400).end();
  res.end();
});`)],
  ['a login gives a login token back', express(`app.post('/login', async (req, res) => {
  const user = await User.findOne({ email: String(req.body.email) });
  if (!user || !(await bcrypt.compare(String(req.body.password), user.password))) return res.status(401).end();
  const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1d' });
  res.json({ token, user: { id: user.id, role: user.role } });
});`)],
  ['the answer only says that a code was sent', express(`app.post('/send-otp', async (req, res) => {
  const otp = crypto.randomInt(100000, 999999).toString();
  await User.updateOne({ email: String(req.body.email) }, { otp, otpExpires: Date.now() + 600000 });
  await sendSms(req.body.phone, otp);
  res.json({ success: true, message: 'OTP sent', otpSent: true, otpExpires: 600 });
});`)],
  ['the code is only in the answer on the computer of a developer', express(`app.post('/send-otp', async (req, res) => {
  const otp = crypto.randomInt(100000, 999999).toString();
  await User.updateOne({ email: String(req.body.email) }, { otp, otpExpires: Date.now() + 600000 });
  res.json({ success: true, ...(process.env.NODE_ENV !== 'production' && { otp }) });
});`)],
  ['after the right code, a second token for the last step', express(`app.post('/verify-otp', async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp) return res.status(400).end();
  const user = await User.findOne({ email: String(email) });
  if (!user || user.otp !== otp) return res.status(400).end();
  const resetToken = crypto.randomBytes(20).toString('hex');
  user.resetToken = resetToken;
  user.resetExpires = Date.now() + 600000;
  await user.save();
  res.json({ resetToken });
});`)],
  ['the code is checked for being empty first', express(`app.post('/verify-otp', async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp) return res.status(400).end();
  const user = await User.findOne({ email: String(email) });
  if (!user || user.otp !== otp) return res.status(400).end();
  res.end();
});`)],
  ['a role from a list without the administrator', express(`app.post('/register', async (req, res) => {
  const { email, password, role } = req.body;
  if (!['user', 'seller'].includes(role)) return res.status(400).end();
  const user = await User.create({ email, password: await bcrypt.hash(password, 12), role });
  res.json({ id: user.id });
});`)],
  ['the server chooses the role', express(`app.post('/register', async (req, res) => {
  const { email, password, role } = req.body;
  const user = await User.create({ email, password: await bcrypt.hash(password, 12), role: role === 'seller' ? 'seller' : 'user' });
  res.json({ id: user.id });
});`)],
  ['the role of the administrator is refused', express(`app.post('/register', async (req, res) => {
  const { email, password, role } = req.body;
  if (role === 'admin') return res.status(403).end();
  const user = await User.create({ email, password: await bcrypt.hash(password, 12), role });
  res.json({ id: user.id });
});`)],
  ['an administrator changes a role', express(`app.put('/users/:id', protect, admin, async (req, res) => {
  const user = await User.findById(req.params.id);
  user.role = req.body.role;
  await user.save();
  res.end();
});`)],
  ['the function asks for an administrator itself', express(`app.put('/users/:id', protect, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).end();
  const user = await User.findById(req.params.id);
  user.role = req.body.role;
  await user.save();
  res.end();
});`)],
  ['people are searched by role', express(`app.get('/users', protect, async (req, res) => {
  const users = await User.find({ role: String(req.query.role) }).select('name').limit(20);
  res.json(users);
});`)],
  ['the roles in a chat with an AI', express(`app.post('/chat', protect, async (req, res) => {
  const messages = [{ role: 'system', content: 'Be kind' }, { role: 'user', content: req.body.message }];
  res.json(await ask(messages));
});`)],
  ['the payment service is asked first', express(`app.post('/orders/:id/pay', protect, async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, owner: req.user.id });
  const intent = await stripe.paymentIntents.retrieve(order.intentId);
  if (intent.status !== 'succeeded') return res.status(402).end();
  order.isPaid = true;
  await order.save();
  res.json(order);
});`)],
  ['the payment service calls with a signature', express(`app.post('/webhook/pay', async (req, res) => {
  const good = crypto.createHmac('sha512', process.env.KEY).update(JSON.stringify(req.body)).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(good), Buffer.from(String(req.headers['x-signature'])))) return res.status(401).end();
  await Order.updateOne({ _id: String(req.body.order) }, { isPaid: true });
  res.end();
});`)],
  ['an administrator marks an order as paid', express(`app.put('/orders/:id/paid', protect, admin, async (req, res) => {
  await Order.updateOne({ _id: req.params.id }, { isPaid: true });
  res.end();
});`)],
  ['a new order begins as not paid', express(`app.post('/orders', protect, async (req, res) => {
  const order = await Order.create({ owner: req.user.id, isPaid: false, status: 'pending' });
  res.json(order);
});`)],
  ['orders are searched by status', express(`app.get('/orders', protect, async (req, res) => {
  const orders = await Order.find({ owner: req.user.id, status: String(req.query.status), isPaid: true }).limit(20);
  res.json(orders);
});`)],
  ['a task has a status too', express(`app.put('/tasks/:id', protect, async (req, res) => {
  const { status } = req.body;
  await Task.updateOne({ _id: req.params.id, owner: req.user.id }, { status });
  res.end();
});`)],
  ['the money comes from a balance in the app', express(`app.post('/orders/:id/pay', protect, async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, owner: req.user.id });
  const done = await User.updateOne({ _id: req.user.id, balance: { $gte: order.total } }, { $inc: { balance: -order.total } });
  if (!done.modifiedCount) return res.status(402).end();
  order.isPaid = true;
  await order.save();
  res.json(order);
});`)],
  ['a login check that refuses', express('app.get(\'/a\', protect, (req, res) => res.end());')],
  ['an optional login check', express(`const optionalAuth = (req, res, next) => {
  try {
    req.user = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
  } catch (err) {
    req.user = null;
  }
  next();
};
app.get('/posts', optionalAuth, (req, res) => res.json({ me: Boolean(req.user) }));`)],
  ['a login check that passes the error on', express(`const requireAuth = (req, res, next) => {
  try {
    req.user = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    next(err);
  }
};
app.get('/posts', requireAuth, (req, res) => res.end());`)],
  ['a login check with a callback that refuses', express(`function requireAuth(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.sendStatus(401);
  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
}
app.get('/posts', requireAuth, (req, res) => res.end());`)],
  ['a login check that sends people to the login page, and one that only fills in the user', express(`function requireAuth(req, res, next) {
  const token = req.cookies.token;
  if (token) {
    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        console.log(err.message);
        res.redirect('/login');
      } else {
        next();
      }
    });
  } else {
    res.redirect('/login');
  }
}
function checkUser(req, res, next) {
  jwt.verify(req.cookies.token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      res.locals.user = null;
      next();
    } else {
      res.locals.user = decoded;
      next();
    }
  });
}
app.use(checkUser);
app.get('/posts', requireAuth, (req, res) => res.end());`)],
  ['a refusal followed by an error', express(`function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(401);
    throw new Error('Not authorized as an admin');
  }
}
const requireAuth = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      token = req.headers.authorization.split(' ')[1];
      req.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch (error) {
      res.status(401);
      throw new Error('Not authorized, token failed');
    }
  }
  if (!token) {
    res.status(401);
    throw new Error('Not authorized, no token');
  }
};
app.get('/posts', requireAuth, requireAdmin, (req, res) => res.end());`)],
  ['a token that cannot be read counts as expired', {
    'token.js': `const jwt = require('jsonwebtoken');
exports.isTokenExpired = (token) => {
  try {
    return jwt.decode(token).exp * 1000 < Date.now();
  } catch (e) {
    return true;
  }
};
`,
  }],
  ['a new password asks for the old one', express(`app.post('/change-password', protect, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!(await bcrypt.compare(String(req.body.currentPassword), user.password))) return res.status(403).end();
  user.password = await bcrypt.hash(String(req.body.newPassword), 12);
  await user.save();
  res.end();
});`)],
  ['a message names its receiver', express(`app.post('/messages', protect, async (req, res) => {
  const message = await Message.create({ sender: req.user.id, receiver: String(req.body.userId), text: String(req.body.text) });
  res.json(message);
});`)],
  ['a team gets a new member', express(`app.post('/teams/:id/members', protect, async (req, res) => {
  const member = await Member.create({ team: req.params.id, user: req.body.userId });
  res.json(member);
});`)],
  ['the page size has an upper limit', express(`app.get('/orders', protect, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  res.json(await Order.find({ owner: req.user.id }).limit(limit));
});`)],
  ['a public page may be kept by others', express(`app.get('/products', async (req, res) => {
  const products = await Product.find().limit(20);
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(products);
});`)],
  ['a message is made safe before it goes into an email', express(`app.post('/contact', async (req, res) => {
  await transporter.sendMail({ to: process.env.OWNER, subject: 'New message', html: '<p>' + escapeHtml(req.body.message) + '</p>' });
  res.end();
});`)],
  ['only the refresh token lasts for a year', {
    'token.js': `const jwt = require('jsonwebtoken');
exports.make = (id) => ({ access: jwt.sign({ id }, process.env.A, { expiresIn: '15m' }), refreshToken: jwt.sign({ id }, process.env.B, { expiresIn: '365d' }) });
`,
  }],
  ['a coupon is looked up and used in one step', express(`app.post('/coupon', protect, async (req, res) => {
  const coupon = await Coupon.findOneAndUpdate({ code: String(req.body.code), used: false }, { used: true });
  if (!coupon) return res.status(400).end();
  res.json({ amount: coupon.amount });
});`)],
  ['Supabase tables with the usual rules', {
    ...uses('next', 'react', '@supabase/supabase-js'),
    'supabase/migrations/1.sql': `create table public.profiles (id uuid primary key, bio text);
alter table public.profiles enable row level security;
create policy "Public profiles are viewable by everyone." on profiles for select using (true);
create policy "Users can insert their own profile." on profiles for insert with check ((select auth.uid()) = id);
create policy "Users can update own profile." on profiles for update using ((select auth.uid()) = id);
`,
  }],
  ['a PostgreSQL database that browsers cannot reach', {
    'schema.sql': `create table profiles (id serial primary key, email text unique);
`,
  }],
  ['a server action that asks for a login', {
    ...uses('next', 'react', '@supabase/supabase-js'),
    'app/actions.ts': `'use server';
import { auth } from '@/auth';
import { db } from '@/lib/db';

export async function deletePost(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error('Log in first');
  await db.post.delete({ where: { id, authorId: session.user.id } });
}
`,
  }],
  ['a Python decorator that refuses', {
    'app.py': `import functools, jwt, os
from flask import Flask, request, jsonify
app = Flask(__name__)

def login_required(f):
    @functools.wraps(f)
    def wrapper(*args, **kwargs):
        try:
            request.user = jwt.decode(request.headers['Authorization'], os.environ['KEY'], algorithms=['HS256'])
        except Exception:
            return jsonify(error='log in'), 401
        return f(*args, **kwargs)
    return wrapper

@app.route('/orders')
@login_required
def orders():
    return jsonify([])
`,
  }],
  ['Django REST sign-up without a role', {
    'views.py': `from django.contrib.auth.models import User
from rest_framework.response import Response
from rest_framework.decorators import api_view

@api_view(['POST'])
def register(request):
    serializer = UserSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = User.objects.create_user(username=serializer.validated_data['username'], password=serializer.validated_data['password'], is_staff=False)
    return Response({'id': user.id})
`,
    'urls.py': `from django.urls import path
from . import views
urlpatterns = [path('register/', views.register)]
`,
  }],
  ['PHP compares two passwords that were typed just now', {
    'register.php': `<?php
if ($_POST['password'] != $_POST['password2']) { die('not equal'); }
if (!password_verify($_POST['password'], $row['password'])) { exit; }
`,
  }],
  ['PHP compares a token with hash_equals', {
    'reset.php': `<?php
$row = find($_GET['id']);
if (is_string($_GET['token'] ?? null) && hash_equals($row['reset_token'], $_GET['token'])) {
  show_form();
}
`,
  }],
  ['Spring Security refuses after the filter', {
    'JwtFilter.java': `package shop;
import org.springframework.security.core.context.SecurityContextHolder;
public class JwtFilter extends OncePerRequestFilter {
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws IOException, ServletException {
    try {
      SecurityContextHolder.getContext().setAuthentication(jwt.verify(request.getHeader("Authorization")));
    } catch (Exception e) {
      log.warn("bad token");
    }
    chain.doFilter(request, response);
  }
}
`,
  }],
  ['a Java token check that says no after an error', {
    'Tokens.java': `package shop;
public class Tokens {
  public boolean validateJwtToken(String token) {
    try {
      Jwts.parser().verifyWith(key()).build().parse(token);
      return true;
    } catch (MalformedJwtException e) {
      logger.error("Invalid JWT token");
    } catch (ExpiredJwtException e) {
      logger.error("JWT token is expired");
    }
    return false;
  }
}
`,
  }],
  ['Go middleware that refuses', {
    'main.go': `package main

func requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, err := verifyToken(r.Header.Get("Authorization"))
		if err != nil {
			http.Error(w, "log in", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, claims)))
	})
}
`,
  }],
  ['a Laravel guard that refuses', {
    'app/Http/Middleware/CheckToken.php': `<?php
class CheckToken {
  public function handle($request, Closure $next) {
    try {
      $user = JWTAuth::parseToken()->authenticate();
    } catch (Exception $e) {
      return response()->json(['message' => 'log in'], 401);
    }
    return $next($request);
  }
}
`,
  }],
  ['a short order number is not a secret code', {
    'orders.js': `exports.makeNumber = () => {
  const orderNumber = Math.floor(1000 + Math.random() * 9000);
  return orderNumber;
};
`,
  }],
  ['the secret for an authenticator app is shown once', {
    ...uses('express', 'speakeasy'),
    'server.js': `const express = require('express');
const speakeasy = require('speakeasy');
const { protect } = require('./auth');
const app = express();
app.post('/2fa/setup', protect, async (req, res) => {
  const secret = speakeasy.generateSecret({ name: 'Shop' });
  req.user.twoFactorSecret = secret.base32;
  await req.user.save();
  res.json({ secret: secret.base32, otpauthUrl: secret.otpauth_url, backupCodes: makeBackupCodes() });
});
app.listen(3000);
`,
    'auth.js': `exports.protect = (req, res, next) => (req.user ? next() : res.status(401).end());
`,
  }],
  ['someone gets the link to invite others', {
    ...uses('express'),
    'server.js': `const express = require('express');
const crypto = require('crypto');
const { protect } = require('./auth');
const app = express();
app.post('/teams/:id/invites', protect, async (req, res) => {
  const token = crypto.randomBytes(16).toString('hex');
  await Invite.create({ team: req.params.id, token, createdBy: req.user.id });
  res.json({ link: \`\${process.env.APP}/join/\${token}\` });
});
app.listen(3000);
`,
    'auth.js': `exports.protect = (req, res, next) => (req.user ? next() : res.status(401).end());
`,
  }],
  ['a seller changes the status of an order', {
    ...uses('express'),
    'server.js': `const express = require('express');
const { protect, seller } = require('./auth');
const app = express();
app.put('/orders/:id/status', protect, seller, async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, seller: req.user.id });
  if (!['packed', 'shipped'].includes(req.body.status)) return res.status(400).end();
  order.status = req.body.status;
  await order.save();
  res.json(order);
});
app.listen(3000);
`,
    'auth.js': `exports.protect = (req, res, next) => (req.user ? next() : res.status(401).end());
exports.seller = (req, res, next) => (req.user.role === 'seller' ? next() : res.status(403).end());
`,
  }],
  ['a to-do is marked as done', {
    ...uses('express'),
    'server.js': `const express = require('express');
const { protect } = require('./auth');
const app = express();
app.put('/todos/:id', protect, async (req, res) => {
  const todo = await Todo.findOne({ _id: req.params.id, owner: req.user.id });
  todo.completed = req.body.completed;
  todo.status = 'completed';
  await todo.save();
  res.json(todo);
});
app.listen(3000);
`,
    'auth.js': `exports.protect = (req, res, next) => (req.user ? next() : res.status(401).end());
`,
  }],
  ['a NestJS guard that refuses', {
    ...uses('@nestjs/common', '@nestjs/jwt'),
    'src/roles.guard.ts': `import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride('isPublic', [context.getHandler()]);
    if (isPublic) return true;
    const request = context.switchToHttp().getRequest();
    const token = this.extractToken(request);
    if (!token) throw new UnauthorizedException();
    try {
      request.user = await this.jwt.verifyAsync(token, { secret: process.env.JWT_SECRET });
    } catch {
      throw new UnauthorizedException();
    }
    return true;
  }

  private extractToken(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
`,
  }],
  ['a NestJS administrator makes accounts', {
    ...uses('@nestjs/common'),
    'src/users.controller.ts': `import { Body, Controller, Post, UseGuards } from '@nestjs/common';

@Controller('users')
@UseGuards(AuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @Roles(Role.Admin)
  create(@Body() dto: CreateUserDto) {
    return this.users.create({ email: dto.email, role: dto.role });
  }
}
export enum Role { User = 'user', Admin = 'admin' }
`,
  }],
  ['the forms of Django itself', {
    'views.py': `from django.contrib.auth import authenticate, login, update_session_auth_hash
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import PasswordChangeForm, UserCreationForm
from django.shortcuts import redirect, render

def register(request):
    form = UserCreationForm(request.POST or None)
    if form.is_valid():
        user = form.save()
        login(request, user)
        return redirect('home')
    return render(request, 'register.html', {'form': form})

@login_required
def change_password(request):
    form = PasswordChangeForm(request.user, request.POST or None)
    if form.is_valid():
        user = form.save()
        update_session_auth_hash(request, user)
        return redirect('home')
    return render(request, 'change.html', {'form': form})
`,
    'urls.py': `from django.urls import path
from . import views
urlpatterns = [path('register/', views.register), path('password/change/', views.change_password)]
`,
  }],
  ['FastAPI with a reset link by email and the old password', {
    'main.py': `from fastapi import APIRouter, Depends, HTTPException
from app import crud, security

router = APIRouter()

@router.post('/password-recovery/{email}')
def recover_password(email: str, session: SessionDep):
    user = crud.get_user_by_email(session=session, email=email)
    if not user:
        raise HTTPException(status_code=404, detail='Not found')
    password_reset_token = generate_password_reset_token(email=email)
    send_email(email_to=user.email, html_content=generate_reset_password_email(token=password_reset_token))
    return Message(message='Password recovery email sent')

@router.post('/reset-password/')
def reset_password(session: SessionDep, body: NewPassword):
    email = verify_password_reset_token(token=body.token)
    if not email:
        raise HTTPException(status_code=400, detail='Invalid token')
    user = crud.get_user_by_email(session=session, email=email)
    user.hashed_password = security.get_password_hash(password=body.new_password)
    session.add(user)
    session.commit()
    return Message(message='Password updated successfully')

@router.patch('/me/password')
def update_password_me(session: SessionDep, body: UpdatePassword, current_user: CurrentUser):
    if not security.verify_password(body.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail='Incorrect password')
    current_user.hashed_password = security.get_password_hash(body.new_password)
    session.commit()
    return Message(message='Password updated successfully')
`,
  }],
  ['Flask-Login', {
    'app.py': `from flask import Flask, request, redirect
from flask_login import LoginManager, login_required, current_user
app = Flask(__name__)
login_manager = LoginManager(app)

@login_manager.user_loader
def load_user(user_id):
    try:
        return db.session.get(User, int(user_id))
    except ValueError:
        return None

@app.route('/notes', methods=['POST'])
@login_required
def add_note():
    note = Note(text=request.form['text'], user_id=current_user.id)
    db.session.add(note)
    db.session.commit()
    return redirect('/notes')
`,
  }],
  ['a Laravel controller with the owner from the login', {
    'routes/web.php': `<?php
use App\\Http\\Controllers\\PostController;
Route::middleware('auth')->group(function () {
  Route::post('/posts', [PostController::class, 'store']);
  Route::put('/password', [PostController::class, 'password']);
});
`,
    'app/Http/Controllers/PostController.php': `<?php
namespace App\\Http\\Controllers;
class PostController extends Controller {
  public function store(Request $request) {
    $data = $request->validate(['title' => 'required|max:200', 'body' => 'required']);
    $post = $request->user()->posts()->create($data);
    return redirect()->route('posts.show', $post);
  }
  public function password(Request $request) {
    $data = $request->validate(['current_password' => ['required', 'current_password'], 'password' => ['required', 'confirmed', 'min:8']]);
    $request->user()->update(['password' => Hash::make($data['password'])]);
    return back();
  }
}
`,
  }],
  ['Spring sign-up with a fixed role', {
    'AuthController.java': `package shop;
@RestController
@RequestMapping("/api/auth")
public class AuthController {
  @PostMapping("/signin")
  public ResponseEntity<?> login(@Valid @RequestBody LoginRequest request) {
    Authentication authentication = manager.authenticate(new UsernamePasswordAuthenticationToken(request.getUsername(), request.getPassword()));
    String jwt = jwtUtils.generateJwtToken(authentication);
    return ResponseEntity.ok(new JwtResponse(jwt));
  }
  @PostMapping("/signup")
  public ResponseEntity<?> register(@Valid @RequestBody SignupRequest request) {
    User user = new User(request.getUsername(), request.getEmail(), encoder.encode(request.getPassword()));
    Role userRole = roleRepository.findByName(ERole.ROLE_USER).orElseThrow();
    user.setRoles(Set.of(userRole));
    userRepository.save(user);
    return ResponseEntity.ok(new MessageResponse("User registered"));
  }
}
`,
  }],
  ['ASP.NET Identity', {
    'AccountController.cs': `[Authorize]
public class AccountController : Controller {
  [HttpPost]
  public async Task<IActionResult> ChangePassword(ChangePasswordViewModel model) {
    if (!ModelState.IsValid) return View(model);
    var user = await _userManager.GetUserAsync(User);
    var result = await _userManager.ChangePasswordAsync(user, model.OldPassword, model.NewPassword);
    return result.Succeeded ? RedirectToAction("Index") : View(model);
  }
  [AllowAnonymous]
  [HttpPost]
  public async Task<IActionResult> Register(RegisterViewModel model) {
    var user = new ApplicationUser { UserName = model.Email, Email = model.Email };
    var result = await _userManager.CreateAsync(user, model.Password);
    if (result.Succeeded) await _userManager.AddToRoleAsync(user, "Member");
    return RedirectToAction("Index");
  }
}
`,
  }],
  ['Gin with the owner from the login', {
    'main.go': `package main

import "github.com/gin-gonic/gin"

func AuthRequired() gin.HandlerFunc {
	return func(c *gin.Context) {
		token := c.GetHeader("Authorization")
		claims, err := ParseToken(token)
		if err != nil {
			c.AbortWithStatusJSON(401, gin.H{"error": "log in"})
			return
		}
		c.Set("userID", claims.UserID)
		c.Next()
	}
}

func createPost(c *gin.Context) {
	var input PostInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	post := Post{Title: input.Title, UserID: c.GetUint("userID")}
	db.Create(&post)
	c.JSON(201, post)
}

func main() {
	r := gin.Default()
	r.POST("/posts", AuthRequired(), createPost)
	r.Run()
}
`,
  }],
  ['Rails with has_secure_password', {
    'config/routes.rb': `Rails.application.routes.draw do
  resources :posts
  resources :users, only: [:create]
end
`,
    'app/controllers/application_controller.rb': `class ApplicationController < ActionController::Base
  before_action :require_login

  def require_login
    redirect_to login_path unless current_user
  end

  def current_user
    @current_user ||= User.find_by(id: session[:user_id])
  end
end
`,
    'app/controllers/posts_controller.rb': `class PostsController < ApplicationController
  def create
    post = current_user.posts.create!(params.require(:post).permit(:title, :body))
    redirect_to post
  end
end
`,
    'app/controllers/users_controller.rb': `class UsersController < ApplicationController
  skip_before_action :require_login

  def create
    user = User.create!(params.require(:user).permit(:email, :password))
    session[:user_id] = user.id
    redirect_to root_path
  end
end
`,
    'app/models/user.rb': `class User < ApplicationRecord
  has_secure_password
  enum :role, { member: 0, admin: 1 }
end
`,
  }],
  ['roles in the session of Auth.js', {
    ...uses('next', 'react', 'next-auth'),
    'auth.ts': `import NextAuth from 'next-auth';
export const { handlers, auth } = NextAuth({
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = user.role;
      return token;
    },
    session({ session, token }) {
      session.user.role = token.role;
      return session;
    },
  },
});
`,
    'app/api/admin/users/route.ts': `import { auth } from '@/auth';
export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'admin') return new Response('No', { status: 403 });
  const { id, role } = await req.json();
  await db.user.update({ where: { id }, data: { role } });
  return Response.json({ ok: true });
}
`,
  }],
  ['Stripe checkout with its webhook', {
    ...uses('next', 'react', 'stripe'),
    'app/api/checkout/route.ts': `import Stripe from 'stripe';
import { auth } from '@/auth';
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
export async function POST(req: Request) {
  const session = await auth();
  if (!session) return new Response('Log in', { status: 401 });
  const { orderId } = await req.json();
  const order = await db.order.findFirst({ where: { id: orderId, userId: session.user.id } });
  const checkout = await stripe.checkout.sessions.create({ line_items: order.lines, mode: 'payment', success_url: \`\${process.env.APP}/success\` });
  await db.order.update({ where: { id: order.id }, data: { status: 'pending', checkoutId: checkout.id } });
  return Response.json({ url: checkout.url });
}
`,
    'app/api/webhook/route.ts': `import Stripe from 'stripe';
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
export async function POST(req: Request) {
  const event = stripe.webhooks.constructEvent(await req.text(), req.headers.get('stripe-signature')!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === 'checkout.session.completed') await db.order.update({ where: { checkoutId: event.data.object.id }, data: { status: 'paid', paidAt: new Date() } });
  return Response.json({ received: true });
}
`,
  }],
  ['the login token goes into a cookie', {
    ...uses('express'),
    'server.js': `const express = require('express');
const app = express();
app.get('/auth/github/callback', async (req, res) => {
  const token = await exchange(req.query.code);
  res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'lax' });
  res.redirect('/welcome?new=1');
});
app.listen(3000);
`,
  }],
  ['a PHP cart with orders that begin as pending', {
    'cart.php': `<?php
session_start();
if (!isset($_SESSION['user_id'])) { header('Location: login.php'); exit; }
if ($_SERVER['REQUEST_METHOD'] == 'POST' && $_POST['action'] == 'add') {
  $_SESSION['cart'][] = (int) $_POST['product'];
}
$stmt = $pdo->prepare('INSERT INTO orders (user_id, status) VALUES (?, ?)');
$stmt->execute([$_SESSION['user_id'], 'pending']);
`,
  }],
];
