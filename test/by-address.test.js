// A login check that is switched off by the address can be switched off by every visitor, because visitors write the address.
import { cases, line } from './pairs.js';

const express = (...check) => ({
  'app.js': line("const express = require('express');", "const session = require('express-session');", 'const app = express();', "app.use(session({ secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false }));",
    'app.use((req, res, next) => {', ...check, '});', "app.get('/orders', (req, res) => res.render('orders'));", 'app.listen(3000);'),
});
const header = (...check) => ({
  'admin/includes/header.php': line('<?php', 'session_start();', ...check, '?>', '<!doctype html>', '<html lang="en"><head><title>Shop</title></head><body>'),
  'admin/orders.php': line('<?php', "require 'includes/header.php';", "$found = $conn->query('SELECT id, total FROM orders LIMIT 20');", 'while ($row = $found->fetch_assoc()) echo (int) $row[\'id\'];', '?>', '</body></html>'),
  'admin/login.php': line('<?php', "require 'includes/header.php';", '?>', '<h1>Log in</h1></body></html>'),
});
const AWAY = ["    header('Location: login.php');", '    exit;', '}'];
const filter = (...check) => ({
  'src/main/java/shop/LoginFilter.java': line('package shop;', 'import jakarta.servlet.*;', 'import jakarta.servlet.http.*;', 'public class LoginFilter implements Filter {', '  public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain) throws IOException, ServletException {',
    '    HttpServletRequest request = (HttpServletRequest) req;', '    HttpServletResponse response = (HttpServletResponse) res;', '    HttpSession session = request.getSession(false);', ...check, '  }', '}'),
});
const flask = (...check) => ({ 'app.py': line('import os', 'from flask import Flask, redirect, request, session', 'app = Flask(__name__)', "app.secret_key = os.environ['SECRET_KEY']", '', '', '@app.before_request', 'def ask_for_login():', ...check, '', '', "@app.route('/orders')", 'def orders():', "    return 'Your orders'") });
const sharp = (...check) => ({ 'Middleware/LoginMiddleware.cs': line('using Microsoft.AspNetCore.Http.Extensions;', 'namespace Shop;', 'public class LoginMiddleware(RequestDelegate next) {', '  public async Task InvokeAsync(HttpContext context) {', ...check, '    await next(context);', '  }', '}') });
const go = (...check) => ({
  'main.go': line('package main', 'import (', '  "net/http"', '  "strings"', ')', 'func askForLogin(next http.Handler) http.Handler {', '  return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {', '    session, _ := store.Get(r, "session")', ...check, '    next.ServeHTTP(w, r)', '  })', '}'),
});
const rails = (...check) => ({ 'app/controllers/application_controller.rb': line('class ApplicationController < ActionController::Base', '  before_action :ask_for_login', '', '  private', '', '  def ask_for_login', ...check, '  end', 'end') });

const rule = 'login-check-by-address';
cases([
  { rule, about: 'Express, a word in the whole address', pkg: { express: '^5.1.0' },
    fine: [
      express("  if (req.path !== '/login' && !req.session.user) return res.redirect('/login');", '  next();'),
      express("  if (!req.path.startsWith('/login') && !req.session.user) return res.redirect('/login');", '  next();'),
      express("  if (!req.url.startsWith('/login') && !req.session.user) return res.redirect('/login');", '  next();'),
      express("  if (!['/login', '/register'].includes(req.url) && !req.session.user) return res.redirect('/login');", '  next();'),
      express("  if (!req.session.user) return req.originalUrl.includes('/api') ? res.status(401).end() : res.redirect('/login');", '  next();'), // only what the answer looks like
      express("  if (!req.url.includes('/health')) console.log(req.method);", "  if (!req.session.user && req.path !== '/login') return res.redirect('/login');", '  next();'),
      express("  if (req.url.includes('/admin') && !req.session.isAdmin) return res.redirect('/login');", '  next();'),
    ],
    flawed: [
      express("  if (!req.url.includes('/login') && !req.session.user) return res.redirect('/login');", '  next();'),
      express("  if (req.originalUrl.includes('login')) return next();", "  if (!req.session.user) return res.redirect('/login');", '  next();'),
      express('  const address = req.originalUrl;', "  if (!req.session.user && address.indexOf('/login') === -1) {", "    return res.redirect('/login');", '  }', '  next();'),
      express("  if (/\\.(css|js|png)$/.test(req.url) || req.session.user) return next();", "  res.redirect('/login');"),
      express("  const isOpen = ['/login', '/register'].some((page) => req.url.includes(page));", "  if (!isOpen && !req.session.user) return res.redirect('/login');", '  next();'),
    ] },
  { rule, about: 'a header that many PHP pages load', pkg: null,
    fine: [
      header("$page = basename($_SERVER['SCRIPT_NAME']);", "if ($page !== 'login.php' && !isset($_SESSION['admin'])) {", ...AWAY),
      header("if (basename(__FILE__) !== 'login.php' && !isset($_SESSION['admin'])) {", ...AWAY),
      header("$page = basename($_SERVER['PHP_SELF']);", "if (!isset($_SESSION['admin'])) {", ...AWAY, "$title = $page === 'orders.php' ? 'Orders' : 'Shop';"),
    ],
    flawed: [
      header("$page = basename($_SERVER['PHP_SELF']);", "if ($page !== 'login.php' && !isset($_SESSION['admin'])) {", ...AWAY),
      header("if (!isset($_SESSION['admin']) && basename($_SERVER['PHP_SELF']) != 'login.php') {", ...AWAY),
      header("$page = basename($_SERVER['PHP_SELF']);", "if (!in_array($page, ['login.php', 'register.php']) && !isset($_SESSION['admin'])) {", ...AWAY),
      header("if (strpos($_SERVER['REQUEST_URI'], 'login') === false && !isset($_SESSION['admin'])) {", ...AWAY),
      header("$page = basename($_SERVER['PHP_SELF']);", "if ($page != 'login.php') {", "    if (!isset($_SESSION['admin'])) {", ...AWAY, '}'),
      header("$page = basename($_SERVER['PHP_SELF']);", "$forStaff = ['orders.php', 'books.php'];", "if (in_array($page, $forStaff) && !isset($_SESSION['admin'])) {", ...AWAY),
    ] },
  { rule, about: 'a filter in Java', pkg: null,
    fine: [
      filter('    String path = request.getServletPath();', '    boolean isLoggedIn = session != null && session.getAttribute("user") != null;', '    if (isLoggedIn || path.equals("/login")) chain.doFilter(req, res);', '    else response.sendRedirect("login");'),
      filter('    if (session == null && request.getRequestURI().contains("/api/")) { response.sendError(401); return; }', '    if (session == null) { response.sendRedirect("login"); return; }', '    chain.doFilter(req, res);'),
    ],
    flawed: [
      filter('    String uri = request.getRequestURI();', '    boolean isLoggedIn = session != null && session.getAttribute("user") != null;', '    if (isLoggedIn || uri.endsWith("login") || uri.contains(".css")) {', '      chain.doFilter(req, res);', '    } else {', '      response.sendRedirect("login");', '    }'),
      filter('    if (!request.getRequestURI().contains("/login") && (session == null || session.getAttribute("user") == null)) {', '      response.sendRedirect("login");', '      return;', '    }', '    chain.doFilter(req, res);'),
    ] },
  { rule, about: 'Flask', pkg: null,
    fine: [
      flask("    if request.endpoint not in ('login', 'static') and 'user_id' not in session:", "        return redirect('/login')"),
      flask("    if 'login' not in request.path and 'user_id' not in session:", "        return redirect('/login')"),
    ],
    flawed: [
      flask("    if 'login' not in request.url and 'user_id' not in session:", "        return redirect('/login')"),
      flask("    if 'login' in request.full_path:", '        return', "    if 'user_id' not in session:", "        return redirect('/login')"),
    ] },
  { rule, about: 'ASP.NET', pkg: null,
    fine: sharp('    if (!context.Request.Path.StartsWithSegments("/login") && context.User.Identity?.IsAuthenticated != true) {', '      context.Response.Redirect("/login");', '      return;', '    }'),
    flawed: sharp('    if (!context.Request.GetDisplayUrl().Contains("login") && context.User.Identity?.IsAuthenticated != true) {', '      context.Response.Redirect("/login");', '      return;', '    }') },
  { rule, about: 'Go', pkg: null,
    fine: go('    if r.URL.Path != "/login" && session.Values["user"] == nil {', '      http.Redirect(w, r, "/login", http.StatusFound)', '      return', '    }'),
    flawed: go('    if !strings.Contains(r.RequestURI, "/login") && session.Values["user"] == nil {', '      http.Redirect(w, r, "/login", http.StatusFound)', '      return', '    }') },
  { rule, about: 'Rails', pkg: null,
    fine: rails("    redirect_to '/login' if request.path != '/login' && session[:user_id].nil?"),
    flawed: rails("    redirect_to '/login' if !request.fullpath.include?('/login') && session[:user_id].nil?") },
]);
