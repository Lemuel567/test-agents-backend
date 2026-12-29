// Reliability, speed, money and structure of Java, Kotlin, C#, Go and Ruby code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/others.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';
import { APPS } from './small-apps.js';

const many = (n, line) => Array.from({ length: n }, (_, i) => line.replaceAll('#', String(i))).join('\n');

// rule → [language, flawed code, clean code, more code in both]
const CASES = {
  'left-open': [
    ['Java', 'FileInputStream in = new FileInputStream("items.txt");\nint first = in.read();\nreturn first;', 'try (FileInputStream in = new FileInputStream("items.txt")) {\n  return in.read();\n}'],
    ['Java', 'Connection c = dataSource.getConnection();\nPreparedStatement s = c.prepareStatement("SELECT 1");\nreturn s.execute();', 'Connection c = dataSource.getConnection();\ntry {\n  return c.prepareStatement("SELECT 1").execute();\n} finally {\n  c.close();\n}'],
    ['Kotlin', 'val reader = FileReader("items.txt")\nreturn reader.read()', 'return FileReader("items.txt").use { it.read() }'],
    ['C#', 'var file = new StreamReader("items.txt");\nvar line = file.ReadLine();\nreturn Ok(line);', 'using var file = new StreamReader("items.txt");\nvar line = file.ReadLine();\nreturn Ok(line);'],
    ['Go', 'file, err := os.Open("items.txt")\nif err != nil {\n    return\n}\nscanner := bufio.NewScanner(file)\nscanner.Scan()', 'file, err := os.Open("items.txt")\nif err != nil {\n    return\n}\ndefer file.Close()\nscanner := bufio.NewScanner(file)\nscanner.Scan()'],
    ['Go', 'rows, err := db.Query("SELECT name FROM items")\nif err != nil {\n    return\n}\nfor rows.Next() {\n    count++\n}', 'rows, err := db.Query("SELECT name FROM items")\nif err != nil {\n    return\n}\ndefer rows.Close()\nfor rows.Next() {\n    count++\n}'],
    ['Ruby', 'file = File.open("items.txt")\n@first = file.gets', '@first = File.open("items.txt") { |file| file.gets }'],
  ],
  'missing-record': [
    ['Java', 'return items.findById(n).get();', 'return items.findById(n).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));'],
    ['C#', 'var item = await _context.Items.FindAsync(n);\nreturn Ok(item.Name);', 'var item = await _context.Items.FindAsync(n);\nif (item == null) return NotFound();\nreturn Ok(item.Name);'],
    ['Ruby', 'item = Item.find_by(name: q)\nrender json: item.price', 'item = Item.find_by(name: q)\nreturn head(:not_found) unless item\nrender json: item.price'],
  ],
  'load-everything': [
    ['Java', 'return orderRepository.findAll();', 'return orderRepository.findAll(PageRequest.of(n, 20));'],
    ['C#', 'return Ok(await _context.Orders.ToListAsync());', 'return Ok(await _context.Orders.Skip(n * 20).Take(20).ToListAsync());'],
    ['Go', 'var orders []Order\nif err := db.Find(&orders).Error; err != nil {\n    return\n}', 'var orders []Order\nif err := db.Limit(20).Find(&orders).Error; err != nil {\n    return\n}'],
    ['Ruby', '@orders = Order.all', '@orders = Order.limit(20)'],
  ],
  'blocking-call': [
    ['C#', 'var page = _client.GetStringAsync("https://api.example.com/").Result;\nreturn Ok(page);', 'var page = await _client.GetStringAsync("https://api.example.com/");\nreturn Ok(page);'],
  ],
  'debug-leftovers': [
    ['Java', 'try {\n  return items.search(q);\n} catch (IOException e) {\n  e.printStackTrace();\n  throw e;\n}', 'try {\n  return items.search(q);\n} catch (IOException e) {\n  log.error("Search failed", e);\n  throw e;\n}'],
    ['Ruby', 'binding.pry\nhead :ok', 'head :ok'],
    ['C#', 'Debugger.Break();\nreturn Ok();', 'return Ok();'],
  ],
  'swallowed-error': [
    ['Java', 'try {\n  items.refresh();\n} catch (Exception e) {\n}\nreturn "ok";', 'try {\n  items.refresh();\n} catch (Exception e) {\n  log.error("Refresh failed", e);\n}\nreturn "ok";'],
    ['Kotlin', 'try {\n  items.refresh()\n} catch (e: Exception) {\n}\nreturn "ok"', 'try {\n  items.refresh()\n} catch (e: Exception) {\n  log.error("Refresh failed", e)\n}\nreturn "ok"'],
    ['C#', 'try { Refresh(); } catch (Exception) { }\nreturn Ok();', 'try { Refresh(); } catch (Exception e) { _logger.LogError(e, "Refresh failed"); }\nreturn Ok();'],
    ['Go', 'rows, _ := db.Query("SELECT name FROM items")\ndefer rows.Close()', 'rows, err := db.Query("SELECT name FROM items")\nif err != nil {\n    return\n}\ndefer rows.Close()'],
    ['Go', 'db.Exec("DELETE FROM items WHERE id = $1", n)', 'if _, err := db.Exec("DELETE FROM items WHERE id = $1", n); err != nil {\n    log.Print(err)\n}'],
    ['Ruby', 'begin\n  refresh\nrescue\nend\nhead :ok', 'begin\n  refresh\nrescue => e\n  Rails.logger.error(e)\nend\nhead :ok'],
  ],
  'request-no-timeout': [
    ['Go', 'res, err := http.Get("https://api.example.com/")\nshow(w, res, err)', 'client := http.Client{Timeout: 5 * time.Second}\nres, err := client.Get("https://api.example.com/")\nshow(w, res, err)'],
  ],
  'query-in-loop': [
    ['Java', 'for (Order order : orders) {\n  names.add(userRepository.findById(order.getUserId()));\n}\nreturn names;', 'return userRepository.findAllById(ids);'],
    ['Kotlin', 'orders.forEach { order ->\n  names.add(userRepository.findById(order.userId))\n}\nreturn names', 'return userRepository.findAllById(ids)'],
    ['C#', 'foreach (var order in orders) {\n  names.Add(await _context.Users.FindAsync(order.UserId));\n}\nreturn Ok(names);', 'return Ok(await _context.Users.Where(u => ids.Contains(u.Id)).Take(50).ToListAsync());'],
    ['Go', 'for _, order := range orders {\n    if err := db.First(&user, order.UserID).Error; err != nil {\n        return\n    }\n}', 'if err := db.Where("id IN ?", ids).Limit(50).Find(&users).Error; err != nil {\n    return\n}'],
    ['Ruby', 'orders.each do |order|\n  names << User.find(order.user_id).name\nend', 'names = User.where(id: ids).pluck(:name)'],
  ],
  'broken-logic': [
    ['Java', 'return q == "all" ? items.first() : items.search(q);', 'return q.equals("all") ? items.first() : items.search(q);'],
  ],
  'deep-nesting': [
    ['Java', 'if (a) {\n if (b) {\n  if (c) {\n   if (d) {\n    if (e) {\n     if (f) {\n      go();\n     }\n    }\n   }\n  }\n }\n}\nreturn q;', 'if (!a) return null;\nif (!b) return null;\nif (c) {\n if (d) {\n  go();\n }\n}\nreturn q;'],
    ['Go', 'if a {\n if b {\n  if c {\n   if d {\n    if e {\n     if f {\n      step()\n     }\n    }\n   }\n  }\n }\n}', 'if a && b {\n step()\n}'],
    ['Ruby', 'if a\n if b\n  if c\n   if d\n    if e\n     if f\n      go\n     end\n    end\n   end\n  end\n end\nend', 'go if a && b'],
  ],
  'complex-function': [
    ['Java', `${many(22, 'if (n == #) return "#";')}\nreturn q;`, `${many(6, 'if (n == #) return "#";')}\nreturn q;`],
    ['C#', `${many(22, 'if (n == #) return Ok(#);')}\nreturn Ok();`, `${many(6, 'if (n == #) return Ok(#);')}\nreturn Ok();`],
    ['Go', many(22, 'if n == # {\n    step(#)\n}'), many(6, 'if n == # {\n    step(#)\n}')],
    ['Ruby', many(22, 'return head(:ok) if n == #'), many(6, 'return head(:ok) if n == #')],
  ],
  'long-function': [
    ['Kotlin', `${many(160, 'step(#)')}\nreturn "ok"`, `${many(40, 'step(#)')}\nreturn "ok"`],
  ],
  'too-many-parameters': [
    ['Java', 'return "ok";', 'return "ok";', '  void send(PARAMS) {\n    post(a);\n  }', ['int a, int b, int c, int d, int e, int f, int g, int h', 'int a, int b, int c']],
  ],
  'unused-code': [
    ['Java', 'return "ok";', 'return help();', '  private String help() {\n    return "ok";\n  }'],
    ['C#', 'return Ok();', 'return Ok(Help());', '  private string Help() {\n    return "ok";\n  }'],
  ],
  'price-from-browser': [
    ['Java', 'return "ok";', 'return "ok";', '  @PostMapping("/orders")\n  public Object buy(@RequestBody OrderForm form) {\n    Product product = products.findById(form.getProductId()).orElseThrow();\n    Order order = new Order();\n    order.setTotal(PARAMS);\n    orders.save(order);\n    return "ok";\n  }\n  static class OrderForm {\n    private Long productId;\n    private BigDecimal total;\n    private int count;\n  }', ['form.getTotal()', 'product.getPrice()']],
    ['C#', 'return Ok();', 'return Ok();', '  [HttpPost("/orders")]\n  public IActionResult Buy(OrderForm form) {\n    var product = _products.Find(form.ProductId) ?? throw new KeyNotFoundException();\n    var order = new Order { ProductId = product.Id, Total = PARAMS };\n    _orders.Save(order);\n    return Ok();\n  }\n  public class OrderForm {\n    public int ProductId { get; set; }\n    public decimal Total { get; set; }\n  }', ['form.Total', 'product.Price']],
    ['Ruby', 'head :ok', 'head :ok', '  def create\n    product = Product.find(params[:product_id])\n    Order.create!(product: product, total: PARAMS)\n    head :ok\n  end', ['params[:total]', 'product.price']],
  ],
  'negative-amount': [
    ['Java', 'return "ok";', 'return "ok";', '  @PostMapping("/send")\n  @Transactional\n  public Object send(@RequestParam BigDecimal amount) {\n    PARAMS\n    Account account = accounts.findMine();\n    account.setBalance(account.getBalance().subtract(amount));\n    accounts.save(account);\n    return "ok";\n  }', ['', 'if (amount.signum() <= 0) throw new IllegalArgumentException("The amount must be above zero");']],
    ['C#', 'return Ok();', 'return Ok();', '  [HttpPost("/send")]\n  public IActionResult Send(decimal amount) {\n    PARAMS\n    var account = _accounts.Mine();\n    account.Balance -= amount;\n    _context.SaveChanges();\n    return Ok();\n  }', ['', 'if (amount <= 0) return BadRequest();']],
  ],
  'race-on-balance': [
    ['Java', 'return "ok";', 'return "ok";', '  @PostMapping("/send")\n  PARAMS\n  public Object send(@RequestParam @Positive BigDecimal amount) {\n    Account account = accounts.findMine();\n    account.setBalance(account.getBalance().subtract(amount));\n    accounts.save(account);\n    return "ok";\n  }', ['@Transactional', '@Transactional(isolation = Isolation.SERIALIZABLE)']],
  ],
  'session-not-renewed': [
    ['Java', 'return "ok";', 'return "ok";', '  @PostMapping("/login")\n  public Object login(@RequestParam String email, @RequestParam String password, HttpServletRequest request) {\n    User user = users.check(email, password);\n    PARAMS\n    request.getSession().setAttribute("userId", user.getId());\n    return "ok";\n  }', ['', 'request.changeSessionId();']],
    ['Ruby', 'head :ok', 'head :ok', '  def login\n    user = User.check(params[:email], params[:password])\n    PARAMS\n    session[:user_id] = user.id\n    head :ok\n  end', ['', 'reset_session']],
  ],
};

for (const [rule, list] of Object.entries(CASES)) {
  list.forEach(([lang, flawed, clean, more = '', words = ['', '']], i) => {
    test(`${rule} in ${lang} (${i + 1})`, async () => {
      const bad = await runCheck(check, makeProject(APPS[lang](flawed, more.replace('PARAMS', words[0])), { pkg: null }));
      assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
      const good = await runCheck(check, makeProject(APPS[lang](clean, more.replace('PARAMS', words[1])), { pkg: null }));
      assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
    });
  });
}

// Whole files: [rule, language, path, flawed file, clean file, other files]
const FILES = [
  ['shared-between-visitors', 'Java', 'src/main/java/shop/CartController.java', '@RestController\npublic class CartController {\n  private String currentUser;\n  @GetMapping("/me")\n  public String me(Principal principal) {\n    currentUser = principal.getName();\n    return currentUser;\n  }\n}', '@RestController\npublic class CartController {\n  @GetMapping("/me")\n  public String me(Principal principal) {\n    String currentUser = principal.getName();\n    return currentUser;\n  }\n}'],
  ['shared-between-visitors', 'C#', 'Controllers/CartController.cs', 'public class CartController : Controller {\n  private static string currentUser;\n  [HttpGet("/me")]\n  public IActionResult Me() {\n    currentUser = User.Identity.Name;\n    return Ok(currentUser);\n  }\n}', 'public class CartController : Controller {\n  private string currentUser;\n  [HttpGet("/me")]\n  public IActionResult Me() {\n    currentUser = User.Identity.Name;\n    return Ok(currentUser);\n  }\n}'],
  ['shared-between-visitors', 'Go', 'main.go', 'package main\n\nvar visits = make(map[string]int)\n\nfunc home(w http.ResponseWriter, r *http.Request) {\n\tvisits[r.URL.Path]++\n}\n\nfunc main() {\n\thttp.HandleFunc("/", home)\n}\n', 'package main\n\nvar visits = make(map[string]int)\nvar lock sync.Mutex\n\nfunc home(w http.ResponseWriter, r *http.Request) {\n\tlock.Lock()\n\tdefer lock.Unlock()\n\tvisits[r.URL.Path]++\n}\n\nfunc main() {\n\thttp.HandleFunc("/", home)\n}\n'],
  ['shared-between-visitors', 'Ruby', 'app/controllers/carts_controller.rb', 'class CartsController < ApplicationController\n  def show\n    @@current_user = User.find(session[:user_id])\n  end\nend\n', 'class CartsController < ApplicationController\n  def show\n    @current_user = User.find(session[:user_id])\n  end\nend\n'],
  ['money-rounding', 'Java', 'src/main/java/shop/Product.java', 'public class Product {\n  private String name;\n  private double price;\n}\n', 'public class Product {\n  private double weight;\n  private BigDecimal price;\n}\n'],
  ['money-rounding', 'Kotlin', 'src/main/kotlin/shop/Product.kt', 'data class Product(val name: String, val price: Double)\n', 'data class Product(val weight: Double, val price: BigDecimal)\n'],
  ['money-rounding', 'C#', 'Models/Product.cs', 'public class Product {\n  public string Name { get; set; }\n  public double Price { get; set; }\n}\n', 'public class Product {\n  public double Weight { get; set; }\n  public decimal Price { get; set; }\n}\n'],
  ['money-rounding', 'Go', 'product.go', 'package shop\n\ntype Product struct {\n\tName string\n\tPrice float64\n}\n', 'package shop\n\ntype Product struct {\n\tWeight float64\n\tPriceCents int64\n}\n'],
  ['unused-code', 'Java', 'src/main/java/shop/Help.java', 'package shop;\n\nimport java.util.List;\nimport java.util.Map;\n\nclass Help {\n  List<String> all() { return null; }\n}\n', 'package shop;\n\nimport java.util.List;\n\nclass Help {\n  List<String> all() { return null; }\n}\n'],
];
for (const [rule, lang, path, flawed, clean] of FILES) {
  test(`${rule} in a ${lang} file`, async () => {
    const bad = await runCheck(check, makeProject({ [path]: flawed }, { pkg: null }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ [path]: clean }, { pkg: null }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('the line of a finding is right in the middle of a function', async () => {
  const hits = await runCheck(check, makeProject({ 'main.go': 'package main\n\nfunc a() {\n\n\t// a note\n\tfile, err := os.Open("x")\n\tif err != nil {\n\t\treturn\n\t}\n\tread(1)\n}\n' }, { pkg: null }));
  assert.deepEqual(hits.filter((h) => h.rule === 'left-open').map((h) => h.line), [6]);
});
