// The addresses of Python apps: which there are, and what stands in front of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import api from '../src/checks/project/api.js';
import python from '../src/checks/text/python.js';
import { makeProject, runCheck } from './helpers.js';

async function check(files) {
  const project = makeProject(files, { pkg: null });
  const hits = await runCheck(python, project);
  hits.push(...await runCheck(api, project));
  return {
    addresses: project.endpoints.map((e) => `${e.method} ${e.path} ${e.login}`),
    found: hits.filter((h) => /check|injection/.test(h.rule)).map((h) => `${h.rule} ${h.file}:${h.line} ${h.certainty}`).sort(),
  };
}

test('Django: addresses in urls.py, functions and classes in views.py', async () => {
  const { addresses, found } = await check({
    'shop/settings.py': "INSTALLED_APPS = ['django.contrib.auth', 'orders']\nROOT_URLCONF = 'shop.urls'\n",
    'shop/urls.py': "from django.contrib import admin\nfrom django.urls import path, include\n\nurlpatterns = [\n    path('admin/', admin.site.urls),\n    path('orders/', include('orders.urls')),\n]\n",
    'orders/urls.py': "from django.urls import path, re_path\nfrom django.contrib.auth.decorators import login_required\nfrom . import views\nfrom .views import OrderDelete\n\nurlpatterns = [\n    path('', views.listed, name='list'),\n    path('<int:pk>/remove/', views.remove),\n    path('find/<str:name>/', login_required(views.find)),\n    path('<int:pk>/delete/', OrderDelete.as_view()),\n    re_path(r'^old/(?P<code>[\\w-]+)/$', views.old),\n]\n",
    'orders/views.py': "from django.contrib.auth.decorators import login_required\nfrom django.contrib.auth.mixins import LoginRequiredMixin\nfrom django.shortcuts import get_object_or_404, render\nfrom django.views.generic import DeleteView\nfrom .models import Order\n\n@login_required\ndef listed(request):\n    return render(request, 'list.html', {'orders': Order.objects.filter(user=request.user)})\n\ndef remove(request, pk):\n    get_object_or_404(Order, pk=pk).delete()\n    return redirect('/orders/')\n\ndef find(request, name):\n    cursor.execute(f\"SELECT * FROM orders WHERE name = '{name}'\")\n    return render(request, 'list.html', {'orders': cursor.fetchall()})\n\nclass OrderDelete(LoginRequiredMixin, DeleteView):\n    model = Order\n\ndef old(request, code):\n    return render(request, 'x.html')\n",
  });
  assert.deepEqual(addresses, [
    'GET /orders yes', 'GET /orders/<int:pk>/delete yes', 'POST /orders/<int:pk>/delete yes', 'ALL /orders/<int:pk>/remove no', 'GET /orders/find/<str:name> yes', 'GET /orders/old/<code> no',
  ]);
  assert.ok(found.some((f) => f.startsWith('sql-injection orders/views.py:16 likely')), JSON.stringify(found));
  assert.ok(found.some((f) => f.startsWith('no-login-check orders/views.py:11')), JSON.stringify(found));
  assert.ok(!found.some((f) => /no-login-check orders\/views\.py:(8|20)/.test(f)), JSON.stringify(found));
});

test('Django REST framework: view sets without a permission are open', async () => {
  const { addresses, found } = await check({
    'api/urls.py': "from rest_framework.routers import DefaultRouter\nfrom django.urls import path, include\nfrom .views import UserViewSet, PostList, Health\n\nrouter = DefaultRouter()\nrouter.register(r'users', UserViewSet)\n\nurlpatterns = [\n    path('api/', include(router.urls)),\n    path('api/posts/', PostList.as_view()),\n    path('api/health', Health.as_view()),\n]\n",
    'api/views.py': "from rest_framework import viewsets, generics, permissions\nfrom rest_framework.views import APIView\n\nclass UserViewSet(viewsets.ModelViewSet):\n    queryset = User.objects.all()\n    serializer_class = UserSerializer\n\nclass PostList(generics.ListCreateAPIView):\n    queryset = Post.objects.all()\n    permission_classes = [permissions.IsAuthenticatedOrReadOnly]\n\nclass Health(APIView):\n    permission_classes = [permissions.AllowAny]\n    def get(self, request):\n        return Response({'ok': True})\n",
  });
  assert.ok(addresses.some((a) => /^DELETE \/api\/users\/\S+ no$/.test(a)), JSON.stringify(addresses));
  assert.ok(addresses.some((a) => /^POST \/api\/posts yes$/.test(a)), JSON.stringify(addresses));
  assert.ok(found.some((f) => f.startsWith('no-login-check api/views.py:4')) && !found.some((f) => f.includes('api/views.py:8')), JSON.stringify(found));
});

test('FastAPI: prefixes and checks of routers count for their addresses', async () => {
  const remove = (table) => `from fastapi import APIRouter\n\nrouter = APIRouter(${table === 'User' ? "prefix='/users'" : ''})\n\n@router.delete('/{row_id}')\ndef remove(row_id: int, db: Session = Depends(get_db)):\n    db.delete(db.get(${table}, row_id))\n    db.commit()\n`;
  const { addresses, found } = await check({
    'app/main.py': "from fastapi import FastAPI\nfrom app.api import router as api\nfrom app.core.config import settings\n\napp = FastAPI()\napp.include_router(api, prefix=settings.API_PREFIX)\n",
    'app/core/config.py': "class Settings:\n    API_PREFIX: str = '/api/v1'\nsettings = Settings()\n",
    'app/api/__init__.py': "from fastapi import APIRouter, Depends\nfrom app.api import users, notes\nfrom app.deps import get_current_user\n\nrouter = APIRouter()\nrouter.include_router(users.router)\nrouter.include_router(notes.router, prefix='/notes', dependencies=[Depends(get_current_user)])\n",
    'app/api/users.py': remove('User'),
    'app/api/notes.py': remove('Note'),
    'app/deps.py': 'def get_current_user():\n    raise HTTPException(status_code=401)\n',
  });
  assert.equal(addresses.length, 2);
  assert.match(addresses.join('\n'), /^DELETE \/api\/v1\/notes\/\S+ yes\nDELETE \/api\/v1\/users\/\S+ no$/);
  assert.ok(found.some((f) => f.startsWith('no-login-check app/api/users.py:6 likely')), JSON.stringify(found));
  assert.ok(!found.some((f) => f.startsWith('no-login-check app/api/notes.py')), JSON.stringify(found));
});

test('Flask: a check before every request of a blueprint', async () => {
  const { addresses, found } = await check({
    'app.py': "from flask import Flask\nfrom admin import bp\napp = Flask(__name__)\napp.register_blueprint(bp, url_prefix='/admin')\n",
    'admin.py': "from flask import Blueprint, session, abort\nbp = Blueprint('admin', __name__)\n\n@bp.before_request\ndef check():\n    if not session.get('admin'):\n        abort(403)\n\n@bp.route('/users/<int:user_id>', methods=['POST'])\ndef remove(user_id):\n    db.session.delete(User.query.get(user_id))\n    db.session.commit()\n    return ''\n",
  });
  assert.equal(addresses.length, 1);
  assert.match(addresses[0], /^POST \/admin\/users\/\S+ yes$/);
  assert.ok(!found.some((f) => f.startsWith('no-login-check')), JSON.stringify(found));
});

test('addresses in an API description lead to their functions', async () => {
  const { addresses, found } = await check({
    'openapi.yml': "openapi: 3.0.1\nservers:\n  - url: http://localhost:5000\npaths:\n  /users/v1:\n    get:\n      operationId: api.users.get_all\n      responses: {}\n  /users/v1/{username}:\n    delete:\n      operationId: api.users.remove\n      responses: {}\n",
    'app.py': "import connexion\napp = connexion.App(__name__)\napp.add_api('openapi.yml')\n",
    'api/users.py': "from models import User\n\ndef get_all():\n    return User.get_all_users()\n\ndef remove(username):\n    db.execute(f\"DELETE FROM users WHERE username = '{username}'\")\n    return 'ok'\n",
    'models.py': 'class User(db.Model):\n    @staticmethod\n    def get_all_users():\n        return User.query.all()\n',
  });
  assert.equal(addresses.length, 2, JSON.stringify(addresses));
  assert.ok(found.some((f) => f.startsWith('sql-injection api/users.py:7 likely')), JSON.stringify(found));
  assert.ok(found.some((f) => f.startsWith('no-login-check api/users.py:6')), JSON.stringify(found));
});
