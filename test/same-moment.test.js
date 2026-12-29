// Two people do something in the same moment: the last piece in stock, one more vote, money that is spent twice.
import { cases, line } from './pairs.js';

const node = { express: '5.0.0', mongoose: '8.0.0', jsonwebtoken: '9.0.0' };
const vote = (...rows) => ({
  'models/Candidate.js': line("const mongoose = require('mongoose');", "module.exports = mongoose.model('Candidate', new mongoose.Schema({ name: String, voteCount: { type: Number, default: 0 } }));"),
  'routes/votes.js': line("const router = require('express').Router();", "const Candidate = require('../models/Candidate');", "const { protect } = require('../auth');", "router.post('/vote/:id', protect, async (req, res) => {", '  const candidate = await Candidate.findById(req.params.id);', '  if (!candidate) return res.status(404).end();', ...rows.map((r) => `  ${r}`), '  res.json({ ok: true });', '});', 'module.exports = router;'),
  'auth.js': line("const jwt = require('jsonwebtoken');", 'exports.protect = (req, res, next) => { req.user = jwt.verify(req.headers.authorization, process.env.JWT_SECRET); next(); };'),
});
const shop = (...rows) => ({
  'requirements.txt': 'django==5.2\n',
  'store/models.py': line('from django.db import models', 'class Product(models.Model):', '    name = models.CharField(max_length=80)', '    stock = models.PositiveIntegerField(default=0)'),
  'store/urls.py': line('from django.urls import path', 'from . import views', 'urlpatterns = [path("buy/<int:pk>/", views.buy)]'),
  'store/views.py': line('from django.contrib.auth.decorators import login_required', 'from django.db import transaction', 'from django.db.models import F', 'from django.http import JsonResponse', 'from django.shortcuts import get_object_or_404', 'from .models import Product', '@login_required', 'def buy(request, pk):', '    if request.method != "POST":', '        return JsonResponse({}, status=405)', ...rows.map((r) => `    ${r}`), '    return JsonResponse({"ok": True})'),
});
const sequelize = (...rows) => ({
  'routes/buy.js': line("const router = require('express').Router();", "const { sequelize, Product } = require('../models');", "router.post('/buy/:id', async (req, res) => {", ...rows.map((r) => `  ${r}`), '  res.json({ ok: true });', '});', 'module.exports = router;'),
  'models/index.js': line("const { Sequelize, DataTypes } = require('sequelize');", 'const sequelize = new Sequelize(process.env.DATABASE_URL);', "const Product = sequelize.define('Product', { stock: { type: DataTypes.INTEGER, allowNull: false } });", 'module.exports = { sequelize, Product };'),
});
const home = { 'shop/views.py': line('from django.http import HttpResponse', 'def home(request):', '    return HttpResponse("Hello")') };

cases([
  {
    rule: 'race-on-balance', about: 'one more vote', pkg: node,
    fine: [vote('await Candidate.updateOne({ _id: candidate._id }, { $inc: { voteCount: 1 } });'), vote("candidate.name = 'New name';", 'await candidate.save();')],
    flawed: [vote('candidate.voteCount++;', 'await candidate.save();'), vote('candidate.voteCount = candidate.voteCount + 1;', 'await candidate.save();'), vote('candidate.voteCount += 1;', 'await candidate.save();')],
  },
  {
    rule: 'race-on-balance', about: 'a transaction alone does not keep others waiting (Django)',
    fine: [
      shop('with transaction.atomic():', '    product = Product.objects.select_for_update().get(pk=pk)', '    if product.stock < 1:', '        return JsonResponse({"error": "Sold out"}, status=409)', '    product.stock -= 1', '    product.save()'),
      shop('left = Product.objects.filter(pk=pk, stock__gte=1).update(stock=F("stock") - 1)', 'if not left:', '    return JsonResponse({"error": "Sold out"}, status=409)'),
    ],
    flawed: shop('product = get_object_or_404(Product, pk=pk)', 'if product.stock < 1:', '    return JsonResponse({"error": "Sold out"}, status=409)', 'with transaction.atomic():', '    product.stock -= 1', '    product.save()'),
  },
  {
    rule: 'race-on-balance', about: 'a transaction alone does not keep others waiting (Sequelize)', pkg: { express: '5.0.0', sequelize: '6.37.0', pg: '8.0.0' },
    fine: sequelize('await sequelize.transaction(async (t) => {', '  const product = await Product.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });', '  if (product.stock < 1) throw new Error("sold out");', '  product.stock -= 1;', '  await product.save({ transaction: t });', '});'),
    flawed: sequelize('await sequelize.transaction(async (t) => {', '  const product = await Product.findByPk(Number(req.params.id), { transaction: t });', '  if (product.stock < 1) throw new Error("sold out");', '  product.stock -= 1;', '  await product.save({ transaction: t });', '});'),
  },
  {
    rule: 'login-no-rate-limit', about: "Django's ready-made login",
    fine: [
      { 'requirements.txt': 'django==5.2\ndjango-axes==7.0\n', 'shop/settings.py': "INSTALLED_APPS = ['axes']\n", 'shop/urls.py': line('from django.contrib.auth import views as auth_views', 'from django.urls import path', 'from . import views', 'urlpatterns = [path("", views.home), path("login/", auth_views.LoginView.as_view(), name="login")]'), ...home },
      { 'requirements.txt': 'django==5.2\n', 'shop/urls.py': line('from django.contrib import admin', 'from django.urls import path', 'from . import views', 'urlpatterns = [path("", views.home), path("admin/", admin.site.urls)]'), ...home },
    ],
    flawed: [
      { 'requirements.txt': 'django==5.2\n', 'shop/urls.py': line('from django.contrib.auth import views as auth_views', 'from django.urls import path', 'from . import views', 'urlpatterns = [path("", views.home), path("login/", auth_views.LoginView.as_view(), name="login")]'), ...home },
      { 'requirements.txt': 'django==5.2\n', 'shop/urls.py': line('from django.urls import include, path', 'from . import views', 'urlpatterns = [path("", views.home), path("accounts/", include("django.contrib.auth.urls"))]'), ...home },
      { 'requirements.txt': 'django==5.2\ndjangorestframework==3.16\ndjangorestframework-simplejwt==5.5\n', 'shop/urls.py': line('from django.urls import path', 'from rest_framework_simplejwt.views import TokenObtainPairView', 'from . import views', 'urlpatterns = [path("", views.home), path("api/token/", TokenObtainPairView.as_view())]'), ...home },
    ],
  },
]);
