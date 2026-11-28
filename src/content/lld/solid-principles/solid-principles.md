# SOLID Principles — Five Rules for Code That's Easy to Change

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — low-level design** · ShopNorth uses this in [Chapter 3 · Low-Level Design](/tutorials/journey-03-low-level-design)

</div>
<!-- sdlc-stage:end -->

> SOLID isn't about writing more classes. It's about making the *next* change cheap: the new coupon, the new payment method, the database swap. This page takes one real piece of code, ShopNorth's checkout, and applies each principle to it, including when *not* to.

---

## Table of Contents

1. The House Wiring Analogy
2. The Starting Point — ShopNorth's First `OrderService`
3. S — Single Responsibility: One Reason to Change
4. O — Open/Closed: New Features Without Editing Old Code
5. L — Liskov Substitution: Subtypes Must Keep the Promise
6. I — Interface Segregation: Small, Client-Shaped Interfaces
7. D — Dependency Inversion: The Domain Owns the Interfaces
8. The Refactored Design
9. SOLID in Spring Boot
10. When SOLID Makes Code Worse
11. SOLID as a Code-Review Checklist
12. Practice Assignments (Low / Medium / High)
13. Mini Project — Break Up the God Class
14. Interview Corner
15. Quick Reference

---

## 1. The House Wiring Analogy

Think about the electrical wiring in a well-built house:

- **S** — Each circuit breaker covers one area. When the kitchen breaker trips, the bedroom lights stay on. One problem, one place.
- **O** — You plug a new air fryer into a wall socket. Nobody opens the wall and rewires the house for it.
- **L** — Anything with a standard plug must behave like an appliance. A "lamp" that shorts the circuit when you switch it on fits the socket but breaks the promise.
- **I** — A toaster needs a power socket. It doesn't need a socket that also carries a TV antenna and a phone line.
- **D** — Your kettle depends on the socket standard, not on a particular power station. The power company can switch from coal to solar without anyone changing their kettle.

A badly wired house works on the day it's built. The trouble starts on the day you change something. Code is the same: SOLID is about the day of the change.

---

## 2. The Starting Point — ShopNorth's First `OrderService`

Week 3 of ShopNorth. Under deadline pressure, checkout ended up in one class:

```java
// ❌ One class, four teams' rules
@Service
public class OrderService {

    public long placeOrder(Cart cart, String couponCode, String paymentMethod) {
        // 1. Pricing: Marketing changes these rules every campaign
        long total = 0;                                              // paise
        for (CartLine line : cart.lines()) total += line.unitPaise() * line.quantity();
        if ("DIWALI10".equals(couponCode)) total -= Math.min(total / 10, 150_000);
        if ("WELCOME100".equals(couponCode) && total >= 50_000) total -= 10_000;

        // 2. Stock: Operations owns these rules
        for (CartLine line : cart.lines()) {
            jdbc.update("UPDATE stock SET reserved = reserved + ? WHERE sku = ?",
                        line.quantity(), line.sku());
        }

        // 3. Payment: Finance and the payment provider decide this
        PaymentResult payment = new RazorpayClient(apiKey).charge(total, paymentMethod);

        // 4. Email and GST invoice: Customer support and Finance own these
        mailer.send(cart.email(), "Order confirmed", renderEmail(cart, total));
        invoices.store(renderGstInvoicePdf(cart, total));
        return total;
    }
}
```

It works. Then, during the Diwali sale week, three things happened in one sprint:

- Marketing asked for a bank offer. The change touched `total`, and the GST invoices started showing the discounted amount in the wrong field.
- Operations wanted stock reserved for 15 minutes instead of forever. The fix needed the Razorpay test keys to run the tests.
- Two developers edited `OrderService` in the same week and spent an afternoon on merge conflicts.

Nothing here is a typo. The design is the bug: four kinds of change all meet in one method. The rest of this page fixes it one principle at a time.

---

## 3. S — Single Responsibility: One Reason to Change

The popular version, "a class should do one thing", is too vague to apply. The useful version:

> **A class should have one reason to change**, and a "reason" is a *person or team* who asks for changes.

`OrderService` answers to four groups: Marketing (pricing), Operations (stock), Finance (payment, invoices), and Customer support (emails). Every one of them can force an edit to the same method, and every edit risks the other three.

✅ Split along those lines. One class per reason to change, and one small class that only coordinates them:

```java
// ✅ Each collaborator answers to one team; CheckoutService only coordinates
@Service
public class CheckoutService {
    private final PricingEngine pricing;      // Marketing's rules
    private final InventoryPort inventory;    // Operations' stock
    private final OrderRepository orders;     // persistence
    private final Clock clock;

    public CheckoutService(PricingEngine pricing, InventoryPort inventory,
                           OrderRepository orders, Clock clock) {
        this.pricing = pricing; this.inventory = inventory;
        this.orders = orders;   this.clock = clock;
    }

    public Order placeOrder(String customerId, Cart cart, CheckoutRequest request) {
        PriceBreakdown price = pricing.price(new PricingContext(cart.lines(), cart.subtotal(),
                request.couponCode(), request.paymentMethod(), clock.instant()));
        Order order = Order.place(customerId, cart.toOrderItems(), price.total());
        inventory.reserve(order.id(), cart.toOrderItems(), Duration.ofMinutes(15));
        orders.save(order);    // saves the order and its OrderPlaced event (outbox, Chapter 6)
        return order;
    }
}
```

Payment, the confirmation email, and the GST invoice are no longer in checkout at all. They react to the `OrderPlaced` and `OrderPaid` events in their own classes (`OrderConfirmationEmailer`, `GstInvoiceGenerator`), owned by the teams that change them.

### How to spot an SRP violation

| Smell | What it tells you |
|-------|-------------------|
| You can't describe the class without "and" | Several responsibilities |
| The name ends in `Manager`, `Helper`, `Util`, `Processor` | Nobody could name the one job |
| A constructor with 7+ dependencies | It coordinates too much, or does too much |
| Its tests need mocks for unrelated things (payment keys to test stock) | Responsibilities are tangled |
| Two teams keep editing the same file | Two reasons to change share a home |

<div class="callout-warn">

**SRP doesn't mean "one method per class".** Splitting `PricingEngine` into `SubtotalCalculator`, `DiscountSummer` and `DiscountCapper` gives you three classes that always change together for the same team. That's one responsibility spread across three files, which is *harder* to change. Group code by who asks for the change, not by how many methods it has.

</div>

<div class="callout-interview">

**Q: "What does single responsibility actually mean? Every class does more than one thing."**

It means one reason to change, and the useful way to find reasons is to ask who would request the change. In our checkout, pricing changes come from Marketing, stock rules from Operations, and invoice formats from Finance. When those lived in one OrderService, a Marketing change broke invoices. After the split, a new campaign touches only the pricing rules. A class can have many methods and still have one responsibility, as long as they all change for the same people.

</div>

---

## 4. O — Open/Closed: New Features Without Editing Old Code

The pricing code above grows an `if` for every campaign. Each new `if` is an edit to code that already works, followed by retesting every other discount.

> **Open for extension, closed for modification**: you should be able to add new behavior by adding new code, not by changing code that already works.

✅ This is exactly what ShopNorth's `PricingRule` does (Chapter 3). The engine loops over rules; each campaign is its own class:

```java
public interface PricingRule {
    Optional<Adjustment> evaluate(PricingContext ctx);
}

// Marketing's new campaign = one new class. PricingEngine and CheckoutService don't change.
public final class BankOfferRule implements PricingRule {
    private static final Money CAP = Money.rupees(1_500);

    @Override
    public Optional<Adjustment> evaluate(PricingContext ctx) {
        if (!"CARD".equals(ctx.paymentMethod())) return Optional.empty();   // real code also checks the card's bank
        Money tenPercent = ctx.subtotal().percent(10);
        Money discount = tenPercent.isGreaterThan(CAP) ? CAP : tenPercent;
        return Optional.of(new Adjustment("BANK_OFFER", "10% off with XYZ Bank cards", discount));
    }
}
```

`PricingEngine` is *closed* (nobody edits its loop) and the system is *open* (anyone can add a rule). Each rule has its own small unit test, so adding the bank offer can't break the coupon.

```mermaid
flowchart LR
    CS[CheckoutService] --> PE[PricingEngine]
    PE --> R1[SalePriceRule]
    PE --> R2[CouponRule]
    PE --> R3[BankOfferRule]
    PE -.-> R4["NextCampaignRule<br/>(added later, nothing else edited)"]
```

<div class="callout-tip">

**Applying this** — Put extension points where change is *frequent and predictable*, and nowhere else. ShopNorth's discounts change every month, so they get a `PricingRule` interface. The order state machine changes maybe once a year, so it stays a simple transition table (Chapter 3). Ask "how often has this kind of change happened?" before adding an interface; if the answer is "never", you're guessing.

</div>

<div class="callout-info">

**OCP doesn't forbid editing code.** Bug fixes and changed requirements still edit existing classes. The principle is about the *expected* kind of change: when adding the 12th payment method or the 30th campaign requires touching the code that handles the other 11 or 29, the design is fighting you.

</div>

---

## 5. L — Liskov Substitution: Subtypes Must Keep the Promise

> If code works with a type, it must keep working with **any** subtype of it, without knowing which one it got.

That means a subtype may not demand more (stricter inputs), may not deliver less (weaker results), and may not throw surprises the base type never mentioned.

❌ ShopNorth adds cash on delivery:

```java
public interface PaymentMethod {
    PaymentResult charge(Money amount);
    RefundResult refund(String paymentId, Money amount);
}

public class CashOnDelivery implements PaymentMethod {
    public PaymentResult charge(Money amount) { return PaymentResult.collectOnDelivery(amount); }

    public RefundResult refund(String paymentId, Money amount) {
        throw new UnsupportedOperationException("Cash can't be refunded to source");   // ❌
    }
}
```

The nightly refunds job loops over refundable orders and calls `method.refund(...)`. On the first COD order it throws, the job stops at 2 a.m., and every UPI and card refund after it waits until morning. `CashOnDelivery` fits the interface's *signature* but breaks its *promise*.

✅ Make the types tell the truth. Refunding to the original payment is a capability that some methods have and some don't:

```java
public interface PaymentMethod      { PaymentResult charge(Money amount); }
public interface RefundableToSource { RefundResult refund(String paymentId, Money amount); }

public class UpiPayment     implements PaymentMethod, RefundableToSource { /* ... */ }
public class CardPayment    implements PaymentMethod, RefundableToSource { /* ... */ }
public class CashOnDelivery implements PaymentMethod                     { /* ... */ }

// The refund flow handles both cases explicitly; nothing throws by surprise
RefundResult refund(Order order, PaymentMethod method) {
    if (method instanceof RefundableToSource source) {
        return source.refund(order.paymentId(), order.total());
    }
    return bankTransfers.refundToCustomerAccount(order);   // COD: refund to a bank account
}
```

Now the compiler knows COD can't refund to source, and so does every reader.

### LSP is about contracts, not just exceptions

<div class="callout-scenario">

**Scenario**: ShopNorth's `PricingRule` Javadoc says *"evaluate must not change any state; it may be called many times"*. A new `FirstOrderCouponRule` marked the coupon as *used* inside `evaluate()`. It compiled, passed its unit test, and shipped. Then customers started losing their WELCOME100 coupon before paying: the cart page calls `price()` on every quantity change, so the coupon was burned during the preview. **Decision**: That's a Liskov violation without a single exception: the new subtype broke a documented promise of the interface. Coupon redemption moved to the `OrderPaid` handler, and every rule now runs through a shared contract test ("evaluate twice, get the same result, change nothing").

</div>

| LSP smell | Example |
|-----------|---------|
| Subtype throws `UnsupportedOperationException` | `CashOnDelivery.refund()` |
| Callers check for a specific subclass to avoid a method | `if (!(method instanceof CashOnDelivery)) method.refund(...)` |
| Subtype ignores or silently changes an input | A rule that rounds the subtotal before computing its discount |
| Subtype has side effects the base type promised it wouldn't | `FirstOrderCouponRule` above |
| "Is-a" in real life, but not in behavior | Square extends Rectangle: see [OOP Pillars](/tutorials/java-oop) |

<div class="callout-tip">

**Applying this** — Write the contract down (Javadoc on the interface), then enforce it with one **contract test** that runs against every implementation: a JUnit 5 parameterized test over all `PricingRule` beans, or an abstract test class each implementation's test extends. New implementations inherit the checks automatically.

</div>

---

## 6. I — Interface Segregation: Small, Client-Shaped Interfaces

> No client should be forced to depend on methods it doesn't use.

❌ The Inventory team published one big client interface:

```java
public interface InventoryService {
    ReservationResult reserve(UUID orderId, List<OrderItem> items, Duration hold);
    void commit(UUID orderId);
    void adjustStock(String sku, int delta, String reason);
    ImportReport importStockCsv(InputStream csv);
    List<LowStockAlert> lowStockReport(int threshold);
    CycleCountResult runCycleCount(String warehouseCode);
}
```

Checkout uses one of those six methods. Even so:

- Every fake for checkout tests must implement all six.
- Checkout code *can* call `adjustStock`, so a bug or a confused developer can change stock from the checkout path.
- A change to `importStockCsv` changes the shared client library, and every service that depends on it has to upgrade.

✅ Shape interfaces around their *clients*. One adapter class can implement several of them:

```java
public interface InventoryPort      { ReservationResult reserve(UUID orderId, List<OrderItem> items, Duration hold); }  // checkout
public interface StockAdminPort     { void adjustStock(String sku, int delta, String reason);
                                      ImportReport importStockCsv(InputStream csv); }                                  // admin screens
public interface StockReportingPort { List<LowStockAlert> lowStockReport(int threshold); }                             // ops dashboard

@Component
class InventoryHttpAdapter implements InventoryPort, StockAdminPort, StockReportingPort { /* one HTTP client */ }
```

Checkout now depends on a one-method interface; its test fake is a three-line lambda or class.

<div class="callout-scenario">

**Scenario**: ShopNorth's `OrderPlaced` Kafka event grew to 40 fields because every consumer asked for "just one more" (the email service wanted the customer's name, analytics wanted the device type, the warehouse wanted bin locations). Each schema change now needs sign-off from six teams. **Decision**: ISP applies to messages too. Keep the event to the facts of the order (id, customer, items, total). Consumers that need more look it up from the owning service or subscribe to a more specific event. Narrow contracts are what let teams change independently.

</div>

<div class="callout-interview">

**Q: "Interface segregation and single responsibility sound like the same thing. What's the difference?"**

SRP is about the implementation side: why would this class change? ISP is about the client side: what does each caller actually need to see? One InventoryHttpAdapter can have a single responsibility, talking to the Inventory service, and still implement three small interfaces, because checkout, the admin screens and the ops dashboard each need different slices of it. A fat interface hurts its clients even when the class behind it is well designed.

</div>

---

## 7. D — Dependency Inversion: The Domain Owns the Interfaces

> High-level policy should not depend on low-level details. Both should depend on abstractions, and **the abstraction belongs to the high-level side**.

❌ Checkout creates its own infrastructure:

```java
public class CheckoutService {
    private final PostgresOrderRepository orders =
            new PostgresOrderRepository(DataSources.primary());            // ❌ concrete database class
    private final RestInventoryClient inventory =
            new RestInventoryClient("http://inventory:8080");              // ❌ concrete HTTP client
    // ...
}
```

Checkout's tests now need PostgreSQL and a running Inventory service. Moving to a different database client means editing business code. And the most important code in the company imports JDBC and HTTP classes.

✅ The domain declares what it needs, in its own words (ShopNorth's *ports*, Chapter 3). Infrastructure implements those interfaces (*adapters*):

```java
// domain module: no Spring, no JDBC, no HTTP imports
public interface OrderRepository { void save(Order order); Optional<Order> findById(UUID id); }
public interface InventoryPort   { ReservationResult reserve(UUID orderId, List<OrderItem> items, Duration hold); }

// infrastructure module: depends on the domain, never the other way round
@Repository
class JpaOrderRepository implements OrderRepository { /* Spring Data JPA */ }

@Component
class InventoryHttpAdapter implements InventoryPort { /* RestClient + retries + timeouts */ }
```

```mermaid
flowchart LR
    subgraph Infrastructure
        JPA[JpaOrderRepository]
        HTTP[InventoryHttpAdapter]
    end
    subgraph Domain
        CS[CheckoutService]
        OR[["OrderRepository (interface)"]]
        IP[["InventoryPort (interface)"]]
    end
    CS --> OR
    CS --> IP
    JPA -. implements .-> OR
    HTTP -. implements .-> IP
```

Every arrow points *into* the domain. That's the "inversion": without it, the business rules would depend on the database; with it, the database code depends on the business rules.

The payoff is concrete. Checkout tests run with in-memory fakes in milliseconds (Chapter 8), and replacing the inventory HTTP client with a Kafka-based one changes one adapter class.

<div class="callout-info">

**Dependency Injection is not Dependency Inversion.** *Injection* is a mechanism: someone else passes your dependencies in (Spring does it through constructors). *Inversion* is a principle about which way source-code dependencies point and who owns the interface. You can inject a concrete `PostgresOrderRepository` and still violate DIP, and you can follow DIP with no framework at all by passing a fake into a constructor in a unit test.

</div>

---

## 8. The Refactored Design

Here is checkout after all five principles, the same design you build in [Chapter 3](/tutorials/journey-03-low-level-design):

```mermaid
classDiagram
    class CheckoutService {
        +placeOrder(customerId, cart, request) Order
    }
    class PricingEngine {
        +price(ctx) PriceBreakdown
    }
    class PricingRule {
        <<interface>>
        +evaluate(ctx) Optional~Adjustment~
    }
    class InventoryPort {
        <<interface>>
        +reserve(orderId, items, hold) ReservationResult
    }
    class OrderRepository {
        <<interface>>
        +save(order)
        +findById(id) Optional~Order~
    }
    CheckoutService --> PricingEngine
    CheckoutService --> InventoryPort
    CheckoutService --> OrderRepository
    PricingEngine "1" --> "*" PricingRule : applies in order
    PricingRule <|.. CouponRule
    PricingRule <|.. BankOfferRule
    InventoryPort <|.. InventoryHttpAdapter
    OrderRepository <|.. JpaOrderRepository
```

| Principle | Where it shows up | What a change costs now |
|-----------|-------------------|-------------------------|
| Single Responsibility | `PricingEngine`, `Order`, `GstInvoiceGenerator`, `OrderConfirmationEmailer` each answer to one team | A new invoice format touches only `GstInvoiceGenerator` |
| Open/Closed | `PricingRule` implementations | A new campaign is one new class plus its test |
| Liskov Substitution | Payment capabilities split; rule contract test | A new payment method can't crash the refunds job |
| Interface Segregation | `InventoryPort` vs `StockAdminPort` vs `StockReportingPort` | Checkout's test fake is three lines |
| Dependency Inversion | Ports in the domain, adapters in infrastructure | Swapping a database or HTTP client touches one adapter |

---

## 9. SOLID in Spring Boot

Spring makes most of SOLID cheap, if you use it the right way:

```java
// OCP: Spring injects every PricingRule bean, sorted by @Order. A new rule is a new @Component.
@Configuration
class PricingConfig {
    @Bean
    PricingEngine pricingEngine(List<PricingRule> rules) {
        return new PricingEngine(rules);
    }
}

@Component
@Order(30)                              // sale price (10) → coupon (20) → bank offer (30)
class BankOfferRule implements PricingRule { /* ... */ }
```

| Spring feature | SOLID principle it supports |
|----------------|-----------------------------|
| Constructor injection | **SRP alarm**: a constructor with 9 parameters is impossible to ignore (field injection hides it) |
| `List<PricingRule>` / `Map<String, PricingRule>` injection | **OCP**: add an implementation, nothing else changes |
| Interfaces + `@Primary` / `@Qualifier` / `@Profile` | **DIP**: choose the adapter (real, fake, sandbox) outside the domain |
| Extension points like `HandlerInterceptor`, `Converter`, `BeanPostProcessor` | **OCP** in the framework itself: you extend Spring without editing it |

<div class="callout-warn">

**Don't create an interface for every class.** `OrderService` + `OrderServiceImpl` with one implementation forever is ceremony, not DIP. An interface earns its place when it's a **port** (crosses into infrastructure or another service), when there are **two or more real implementations**, or when it's the **seam a test needs**. Spring can inject concrete classes just fine.

</div>

---

## 10. When SOLID Makes Code Worse

Every principle has a failure mode when applied without a reason:

| Over-applied | What it looks like | The cost |
|--------------|-------------------|----------|
| SRP | One class per method; logic for one change scattered across 8 files | Readers can't follow a single flow |
| OCP | Plugin interfaces "in case we need them" | Indirection nobody uses; harder debugging |
| LSP | Deep hierarchies to "model the real world" | Fragile base classes; prefer composition |
| ISP | One interface per method | Wiring noise with no client benefit |
| DIP | `AbstractOrderRepositoryFactoryProvider` | Abstractions with one implementation and no test that needs them |

Two rules keep you honest:

- **Rule of three.** Duplicate once; abstract on the third occurrence, when you can see what actually varies.
- **Closed set? Use a sealed type.** When the variants are fixed and known (order states, a handful of shipping types), a `sealed interface` with an exhaustive `switch` (Java 21) is often better than open polymorphism. The compiler then tells you every place to update when a variant is added. Open/Closed is for sets that keep growing, like pricing campaigns.

```java
sealed interface ShippingOption permits Standard, Express, SameDay {}
record Standard() implements ShippingOption {}
record Express()  implements ShippingOption {}
record SameDay(LocalTime cutoff) implements ShippingOption {}

Money fee(ShippingOption option, Money subtotal) {
    return switch (option) {                       // no default: adding a variant is a compile error here
        case Standard s -> subtotal.isGreaterThan(Money.rupees(499)) ? Money.zero() : Money.rupees(40);
        case Express e  -> Money.rupees(99);
        case SameDay d  -> Money.rupees(149);
    };
}
```

<div class="callout-scenario">

**Scenario**: A new senior engineer "SOLIDified" ShopNorth's notification code: an interface, a factory, and an abstract base class for each of the 3 channels (email, SMS, push), 14 files in total. A product manager then asked to change one SMS template, and it took a day to find where the text lived. **Decision**: Collapse it to one `Notifier` interface with three implementations and the templates in one folder. SOLID exists to make changes cheap. When a design makes the most common change *more* expensive, it's the wrong design, however many principles it cites.

</div>

---

## 11. SOLID as a Code-Review Checklist

You rarely think about SOLID while writing the first draft. It earns its keep in **review**, as a set of questions:

| Ask | Principle | Typical fix |
|-----|-----------|-------------|
| "Which teams would ask to change this class?" (more than one?) | SRP | Split by reason to change; keep an orchestrator |
| "Did this PR edit a switch/if-chain to add a new variant?" | OCP | Strategy + registration, or a sealed type if the set is closed |
| "Does any implementation throw `UnsupportedOperationException` or skip a method?" | LSP | Split the capability into its own interface |
| "Does this client use most of the interface it depends on?" | ISP | Client-shaped interfaces (ports) |
| "Does domain code `new` up a database, HTTP, or SDK client?" | DIP | Port in the domain, adapter in infrastructure |

<div class="callout-tip">

**Applying this** — Add the five questions to your team's pull request template (see [Coding Standards](/tutorials/java-coding-standards)). Reviewers then argue about concrete risks ("Finance and Marketing both edit this file") instead of slogans ("this isn't SOLID").

</div>

---

<!-- practice-pack -->

## 🏋️ Practice Assignments

### 🟢 Low — Build the reflexes

**L1.** Which principle does each one violate?
(a) `ReportService` builds the daily sales numbers, renders them to PDF, and emails them to Finance.
(b) `shippingFee()` has `if (type.equals("STANDARD")) ... else if (type.equals("EXPRESS")) ...` and grows a branch for every new courier option.
(c) `GiftCardPayment implements PaymentMethod` throws on `refund()`.
(d) The catalog page depends on a `ProductService` interface with 25 methods, including `importFromSupplierFeed()`.
(e) `PricingEngine` creates `new JdbcCouponRepository()` in its constructor.

<details>
<summary>Show answer</summary>

(a) **SRP**: three reasons to change (the numbers, the PDF layout, the email list). (b) **OCP**: adding an option edits working code; use a strategy per option, or a sealed type if the set is fixed. (c) **LSP**: the subtype breaks the interface's promise; split out a refund capability. (d) **ISP**: the page needs maybe 3 of the 25 methods. (e) **DIP**: domain logic depends on a concrete database class; depend on a `CouponRepository` port and inject the JDBC adapter.

</details>

**L2.** Is this Dependency Inversion?

```java
@Service
public class CheckoutService {
    private final PostgresOrderRepository orders;
    public CheckoutService(PostgresOrderRepository orders) { this.orders = orders; }
}
```

<details>
<summary>Show answer</summary>

It's dependency **injection** (Spring passes the object in), but not dependency **inversion**: `CheckoutService` still depends on a concrete PostgreSQL class, so its tests need that class and its database. Depend on the `OrderRepository` interface that the domain owns, and let `PostgresOrderRepository` (or `JpaOrderRepository`) implement it.

</details>

**L3.** In one sentence each, what's the "reason to change" for `PricingEngine`, `Order`, and `GstInvoiceGenerator`?

<details>
<summary>Show answer</summary>

`PricingEngine`: Marketing changes how discounts combine. `Order`: the business changes the order lifecycle (which status transitions are allowed). `GstInvoiceGenerator`: Finance or a tax rule changes the invoice format or GST calculation. Three different owners, so three different classes.

</details>

### 🟡 Medium — Apply it

**M1.** Refactor this so a new shipping option needs no edits to `ShippingCalculator`:

```java
public Money shippingFee(Order order) {
    if (order.shippingType().equals("STANDARD")) return order.total().isGreaterThan(Money.rupees(499)) ? Money.zero() : Money.rupees(40);
    if (order.shippingType().equals("EXPRESS"))  return Money.rupees(99);
    if (order.shippingType().equals("SAME_DAY")) return Money.rupees(149);
    throw new IllegalArgumentException("Unknown shipping type");
}
```

<details>
<summary>Show answer</summary>

```java
public interface ShippingOption {
    String code();                         // "STANDARD", "EXPRESS", ...
    Money fee(Order order);
}

@Component class StandardShipping implements ShippingOption {
    public String code() { return "STANDARD"; }
    public Money fee(Order o) { return o.total().isGreaterThan(Money.rupees(499)) ? Money.zero() : Money.rupees(40); }
}

@Component
public class ShippingCalculator {
    private final Map<String, ShippingOption> byCode;

    public ShippingCalculator(List<ShippingOption> options) {
        this.byCode = options.stream().collect(Collectors.toMap(ShippingOption::code, o -> o));
    }

    public Money shippingFee(Order order) {
        ShippingOption option = byCode.get(order.shippingType());
        if (option == null) throw new IllegalArgumentException("Unknown shipping type " + order.shippingType());
        return option.fee(order);
    }
}
```

`Collectors.toMap` fails at startup if two beans claim the same code, which is the behavior you want. If ShopNorth's options were fixed forever, the sealed-type version from section 10 would be just as good, and simpler.

</details>

**M2.** `ReadOnlyCart extends Cart` (used for the order-summary page) throws `UnsupportedOperationException` from `addItem()` and `removeItem()`. What's wrong, and what's the fix?

<details>
<summary>Show answer</summary>

It violates **LSP**: any code holding a `Cart` may call `addItem()`, and with a `ReadOnlyCart` it blows up at runtime. Invert the hierarchy: a read-only view type (`CartView` with `lines()`, `subtotal()`) that the mutable `Cart` implements. The summary page asks for a `CartView`, so the compiler stops anyone from adding items there. The same idea is behind Java's `List.copyOf` returning a list whose mutators throw: convenient, but a known LSP compromise in the JDK.

</details>

**M3.** One `NotificationService` interface is used by checkout (order confirmations), marketing (campaign blasts), and ops (on-call alerts), with 11 methods in total. The marketing team wants to change their methods' signatures every month. Apply ISP.

<details>
<summary>Show answer</summary>

Split it by client: `OrderNotifications` (confirmations, shipping updates), `CampaignMessaging` (bulk sends, unsubscribe handling), `OpsAlerts` (page the on-call person). One implementation may still back several of them at first. Now Marketing's monthly changes touch only `CampaignMessaging` and its callers, checkout never recompiles because of a campaign feature, and ops alerts can later move to a different provider without affecting the others. As a bonus, the checkout service can no longer send a bulk campaign by mistake.

</details>

### 🔴 High — Think like a senior

**H1.** You inherit a 1,400-line `CheckoutController` that prices, reserves stock, charges payments, sends emails and writes invoices, with no tests. Production can't break. Write the refactoring plan.

<details>
<summary>Show answer</summary>

1. **Pin the behavior first**: write characterization tests through the HTTP API (Testcontainers for PostgreSQL, WireMock for the payment provider) covering the main checkout paths, coupons, and failure cases. They assert what the code *does today*, bugs included.
2. **Extract in small, behavior-preserving steps**, each its own PR: move pricing into `PricingEngine` (pure functions, easiest), then put payment behind a `PaymentPort` interface, then move email and invoice into event listeners on `OrderPlaced`.
3. **Introduce ports where the tests need seams**, not everywhere.
4. **Use a feature flag** for the riskiest step (moving emails to async events) and compare outputs in production for a few days.
5. **Measure the result**: lines per class, test run time, and how many files a new coupon touches (target: one new class).

Never do a big-bang rewrite: the old code encodes years of edge cases nobody documented.

</details>

**H2.** Your team's new rule is "every class must have an interface, and no class may exceed 50 lines". Argue for or against.

<details>
<summary>Show answer</summary>

Against, as stated. Both are proxies that SOLID doesn't ask for. Interfaces with exactly one implementation and no test seam add indirection without decoupling anything. A 50-line cap forces artificial splits, so one business rule gets scattered across files (SRP over-applied). Better rules: interfaces for ports and for genuinely multiple implementations; split classes by **reason to change**, using constructor size and test pain as alarms; review the five SOLID questions in PRs. Then measure what the team actually cares about, which is how many files the common changes touch and how long the tests take.

</details>

---

## 🛠️ Mini Project — Break Up the God Class

**Goal**: Take a deliberately messy checkout class and refactor it, one principle at a time, without changing behavior. 2 evenings, plain Java 21 + JUnit 5 (Spring optional).

**Build**

1. Write the starting `OrderService` from section 2 yourself, with pricing (two coupons), stock reservation, a fake payment client, an email sender, and a GST invoice string, all in one method.
2. Write **characterization tests** first: 8-10 cases covering both coupons, the coupon cap, out-of-stock, payment failure, and the invoice output.
3. Refactor in five commits, one per principle: extract `PricingEngine` + `PricingRule` (SRP, OCP), split payment capabilities (LSP), introduce `InventoryPort` (ISP), and move infrastructure behind ports (DIP). The tests must stay green after every commit.
4. Add a **bank offer** rule and a **cash on delivery** payment method. Count the files each change touched before and after the refactoring.
5. Add a contract test that every `PricingRule` must pass (pure, deterministic, never more than the subtotal).

**Acceptance criteria**

- All characterization tests pass unchanged from the first commit to the last.
- The domain package has no imports from `java.sql`, `org.springframework`, or any HTTP client.
- A short README table: change request, files touched before, files touched after.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "Explain SOLID using an example from a real project."**

I'd use an e-commerce checkout. It started as one OrderService that priced, reserved stock, charged payments, and sent emails, so every team's change landed in the same method. Applying SRP, I split it by who asks for changes: a PricingEngine for Marketing, an inventory port for Operations, and event listeners for email and invoices. Open/Closed came from making each discount a PricingRule class, so a new campaign is one new class. Liskov showed up when cash on delivery couldn't refund to source, so refund became a separate capability instead of a method that throws. Interface Segregation gave checkout a one-method InventoryPort, and Dependency Inversion kept those ports in the domain with Spring adapters outside. The measurable result: a new campaign touches one file, and checkout tests run in milliseconds.

**Follow-up trap**: "Which principle matters most?" → Don't pick one by reflex. In practice, SRP and DIP pay off most often, because they decide where changes land and what tests need. OCP matters only where variation is frequent.

</div>

<div class="callout-interview">

**Q: "What's the difference between dependency injection, dependency inversion, and inversion of control?"**

Inversion of control is the broad idea that a framework calls your code instead of your code calling it; Spring's container is an example. Dependency injection is one technique for it: objects receive their dependencies, usually through the constructor, instead of creating them. Dependency inversion is a design principle about direction: high-level business code depends on abstractions that it owns, and low-level details implement them. You can use Spring DI and still violate DIP by injecting a concrete PostgresOrderRepository into your domain, and you can follow DIP with no container by passing a fake into a constructor in a test.

</div>

<div class="callout-interview">

**Q: "A new discount type went live and the GST invoices in production started showing wrong amounts. How do you fix it, and how do you stop it happening again?"**

First the incident: roll back or disable the new rule behind its flag, find the affected invoices from the order IDs since the release, and reissue corrected ones with Finance. Then the cause, which is usually design: pricing and invoicing shared one total variable or one class, so a Marketing change leaked into a Finance output. That's an SRP violation. I'd separate them so the invoice reads a PriceBreakdown with explicit line-level discounts instead of recomputing totals, add a contract test that every pricing rule must pass, and add a test that compares invoice output for a fixed set of orders before and after any pricing change.

**Follow-up trap**: "Isn't this just missing tests?" → Tests catch it, but the design made it likely. With pricing and invoicing separated, the bug needed two mistakes instead of one.

</div>

<div class="callout-interview">

**Q: "Isn't SOLID over-engineering? When would you not apply it?"**

It becomes over-engineering when it's applied without a concrete change in mind. I don't add an interface for a class with one implementation unless it's a port or a test needs the seam. I don't build plugin points for things that have never changed, and for a fixed set of variants I prefer a sealed interface with an exhaustive switch, because the compiler then finds every place to update. My test is simple: SOLID should make the common change cheaper. If a design makes changing one SMS template take a day, it failed, however principled it looks.

</div>

<div class="callout-interview">

**Q: "How does the Liskov substitution principle apply when you're not using inheritance?"**

It applies to every implementation of an interface, because the interface's documented behavior is part of the type. Our PricingRule contract said evaluate must not change state. A new rule marked a coupon as used during evaluation, which compiled and passed its own test, but burned customers' coupons whenever the cart page previewed prices. No exception was thrown; the substitution was still broken. The fix was to move the side effect to the payment step and run one shared contract test against every implementation.

**Follow-up trap**: "Then is Java's unmodifiable List an LSP violation?" → Strictly, yes. `add()` is documented as optional in the `List` contract, which is how the JDK gets away with it. It's a pragmatic compromise, and it's why `List.copyOf` results surprise people at runtime.

</div>

---

## Quick Reference

| Principle | One question | ShopNorth example | Smell |
|-----------|--------------|-------------------|-------|
| **S**ingle Responsibility | Who asks for this class to change? | `PricingEngine` answers to Marketing only | Teams collide in one file |
| **O**pen/Closed | Can I add the next variant without editing old code? | New campaign = new `PricingRule` | `if/else` chain grows per feature |
| **L**iskov Substitution | Does every implementation keep the interface's promise? | COD isn't `RefundableToSource` | `UnsupportedOperationException`, `instanceof` workarounds |
| **I**nterface Segregation | Does each client use what it depends on? | Checkout sees only `InventoryPort.reserve` | Fakes implementing 10 unused methods |
| **D**ependency Inversion | Who owns the interface, and which way do imports point? | Domain owns `OrderRepository`; JPA implements it | `new PostgresSomething()` in business code |
| Over-application | Does this make the common change cheaper? | Sealed `ShippingOption` instead of plugins | Interfaces with one implementation everywhere |

---

## Related Topics

- [How to Think in LLD](/tutorials/lld-thinking-framework) — where the SOLID check fits in a full design interview
- [OOP Pillars](/tutorials/java-oop) — the encapsulation, inheritance, and polymorphism SOLID builds on
- [Spring Beans & DI](/tutorials/spring-beans-di) — dependency injection, the mechanism that makes DIP cheap
- [Coding Standards](/tutorials/java-coding-standards) — SOLID in code review and PR templates

> **SOLID is a tool for making the next change cheap. Ask what is most likely to change, and design so that change touches as little code as possible.**

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — ShopNorth's checkout is designed with these principles in Chapter 3: pricing rules plug in without touching checkout, and the domain depends on small ports that Spring fills in.

**Continue the story:** [Chapter 3 · Low-Level Design](/tutorials/journey-03-low-level-design) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
