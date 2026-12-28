# Migrating from 9.x to 10.x

<style>
  ul > li {
    padding: 4px 0px;
  }
</style>

There are several backwards-breaking changes you should be aware of when migrating from Mongoose 9.x to Mongoose 10.x.

If you're still on Mongoose 8.x or earlier, please read the [Mongoose 8.x to 9.x migration guide](migrating_to_9.html) and upgrade to Mongoose 9.x first before upgrading to Mongoose 10.

## Removed `validateSync()`

Mongoose 10 removes `Document.prototype.validateSync()`. Use the asynchronous `Document.prototype.validate()` method instead.

```javascript
// Mongoose 9
const validationError = doc.validateSync();

// Mongoose 10
await doc.validate();
```

Unlike `validateSync()`, `validate()` runs validation middleware and asynchronous validators.

Mongoose 10 also removes `SchemaType.prototype.doValidateSync()`; use `doValidate()`, which returns a promise.
`Model.bulkSave()` now validates documents using `validate()`, so it also runs validation middleware and asynchronous validators.

## Empty strings throw a cast error for scalar schema types

In Mongoose 10, empty strings throw a cast error for all scalar schema types other than `String`. In Mongoose 9, this behavior varied between schema types. If you need to preserve an empty string, use a `String` schema type or a custom setter or caster.

## Removed on-the-fly casting for documents

Mongoose 10 no longer supports on-the-fly (also called ad hoc) casting for document paths. In Mongoose 9, you could pass a type as the third argument to `Document#set()` or the second argument to `Document#get()` to cast a value for a path that is not in the schema. Mongoose 10 ignores these type arguments and no longer stores ad hoc schema types on individual documents.

```javascript
const schema = new mongoose.Schema({}, { strict: false });
const Test = mongoose.model('Test', schema);
const doc = new Test();

// Worked in Mongoose 9, but throws an error in Mongoose 10
doc.set('count', '42', Number);
doc.get('count', Number);
```

Cast values explicitly instead of relying on adhoc type casting.

The function signature for `Document#set()` and its alias `Document#$set()` is now `function set(path, val, options?)` - the 3rd argument is now `options`.
The `type` argument has been removed.

## Removed support for passing a query to model query methods

Mongoose 10 no longer supports passing a query instance as the filter to model query methods like `find()` and `findOne()`.

If you need to copy a query into another query, use `Query.prototype.merge()`:

```javascript
const query = User.find({ status: 'active' }).select('name');
const queryToRun = User.find().merge(query);

await queryToRun.exec();
```

`Query.prototype.merge()` copies the query's conditions, field selection, and options to the query it is called on.

## Removed `Document.prototype.$ignore()`

Mongoose 10 removes `Document.prototype.$ignore()`.
In Mongoose 9, `doc.$ignore(path)` told Mongoose not to save changes to `path` and not to validate `path` on the next `save()`.
To get the same behavior in Mongoose 10, use `unmarkModified()` so Mongoose does not save changes to `path`, and `validate()` with `pathsToSkip` so Mongoose does not validate `path`.

```javascript
// Mongoose 9
doc.name = null;
doc.$ignore('name');
await doc.save();

// Mongoose 10
doc.name = null;
doc.unmarkModified('name');
await doc.validate({ pathsToSkip: ['name'] });
await doc.save({ validateBeforeSave: false });
```

For paths in subdocuments, pass the full path to `pathsToSkip`.

```javascript
// Mongoose 9
doc.children[0].name = null;
doc.children[0].$ignore('name');
await doc.save();

// Mongoose 10
doc.children[0].name = null;
doc.children[0].unmarkModified('name');
await doc.validate({ pathsToSkip: ['children.0.name'] });
await doc.save({ validateBeforeSave: false });
```

If you used `$ignore()` to skip a `required` check in some cases, like skipping `password` for existing users, use a `required` function instead:

```javascript
const userSchema = new Schema({
  password: {
    type: String,
    required: function() {
      return this.isNew;
    }
  }
});
```

## `unmarkModified()` removes paths from change tracking

In Mongoose 9, `doc.unmarkModified(path)` marked `path` as loaded from the database, so `doc.isInit(path)` returned `true` and Mongoose still validated `path`.
In Mongoose 10, `unmarkModified()` removes `path` from change tracking, so Mongoose no longer validates `path` unless `path` is required.

```javascript
const schema = new Schema({ age: { type: Number, min: 0 } });
const Person = mongoose.model('Person', schema);

const doc = await Person.findOne();
doc.age = -1;
doc.unmarkModified('age');

// Mongoose 9: throws a ValidationError
// Mongoose 10: succeeds, and does not save `age`
await doc.save();
```

Mongoose still validates `path` if `path` will be saved anyway, because the document is new or a parent of `path` is modified.

Calling `unmarkModified()` on a subdocument now also unmarks the path on the parent document.
In Mongoose 9, `doc.child.unmarkModified('name')` had no effect on `doc`, so `doc.save()` still saved `child.name`.

## Document keys are no longer sorted in schema order

Mongoose 6 made document `set()` and the document constructor sort keys into the order they're defined in the schema.
Mongoose 10 removes this sorting because reordering every document's keys has a significant performance cost.
Key order now depends on the order in which Mongoose sets the keys: intermediate objects for nested paths and default values come first, followed by the keys you set in the order you set them.
Nested objects keep the key order of the object you provide.

```javascript
const schema = new Schema({
  profile: {
    name: {
      first: String,
      last: String
    }
  }
});
const Test = mongoose.model('Test', schema);

const doc = new Test({
  profile: { name: { last: 'Musashi', first: 'Miyamoto' } }
});

// Mongoose 9: ['first', 'last'], the schema's key order
// Mongoose 10: ['last', 'first'], the provided object's key order
Object.keys(doc.toObject().profile.name);
```

Key order matters for queries that match an entire nested object, like `{ 'profile.name': { first: 'Miyamoto', last: 'Musashi' } }`, because MongoDB only matches objects with the same keys in the same order.
If you rely on key order, query on individual paths instead, like `{ 'profile.name.first': 'Miyamoto', 'profile.name.last': 'Musashi' }`.

## TypeScript

### Removed generic parameter from `QueryOptions`

In Mongoose 10, `QueryOptions` no longer accepts a generic parameter.
In Mongoose 9, `QueryOptions` accepted a `DocType` generic, but never used it.
`MongooseBaseQueryOptions` and `MongooseUpdateQueryOptions` likewise no longer accept a generic parameter.

```ts
// Worked in Mongoose 9, TypeScript error "Type 'QueryOptions' is not generic" in Mongoose 10
const options: QueryOptions<User> = { lean: true };

// Works in Mongoose 10
const options: QueryOptions = { lean: true };
```

### Text index options use `defaultLanguage` and `languageOverride`

In Mongoose 10, the TypeScript types for `schema.index()` options accept `defaultLanguage` and `languageOverride` instead of `default_language` and `language_override`, consistent with the MongoDB Node.js driver.

```ts
// Worked in Mongoose 9, TypeScript error in Mongoose 10
schema.index({ title: 'text' }, { default_language: 'french' });

// Works in Mongoose 10
schema.index({ title: 'text' }, { defaultLanguage: 'french' });
```
