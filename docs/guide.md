# Schemas

If you haven't yet done so, please take a minute to read the [quickstart](index.html) to get an idea of how Mongoose works.
If you are migrating from 8.x to 9.x please take a moment to read the [migration guide](migrating_to_9.html).

<ul class="toc">
  <li><a href="#definition">Defining your schema</a></li>
  <li><a href="#models">Creating a model</a></li>
  <li><a href="#ids">Ids</a></li>
  <li><a href="#methods">Instance methods</a></li>
  <li><a href="#statics">Statics</a></li>
  <li><a href="#query-helpers">Query Helpers</a></li>
  <li><a href="#indexes">Indexes</a></li>
  <li><a href="#virtuals">Virtuals</a></li>
  <li><a href="#aliases">Aliases</a></li>
  <li><a href="#options">Options</a></li>
  <li><a href="#es6-classes">With ES6 Classes</a></li>
  <li><a href="#plugins">Pluggable</a></li>
  <li><a href="#further-reading">Further Reading</a></li>
</ul>

## Defining your schema {#definition}

Everything in Mongoose starts with a Schema. Each schema maps to a MongoDB
collection and defines the shape of the documents within that collection.

```javascript
import mongoose from 'mongoose';
const { Schema } = mongoose;

const blogSchema = new Schema({
  title: String, // String is shorthand for {type: String}
  author: String,
  body: String,
  comments: [{ body: String, date: Date }],
  date: { type: Date, default: Date.now },
  hidden: Boolean,
  meta: {
    votes: Number,
    favs: Number
  }
});
```

If you want to add additional keys later, use the
[Schema#add](api/schema.html#schema_Schema-add) method.

Each key in our code `blogSchema` defines a property in our documents which
will be cast to its associated [SchemaType](api/schematype.html#schematype_SchemaType).
For example, we've defined a property `title` which will be cast to the
[String](schematypes.html#strings) SchemaType and property `date`
which will be cast to a `Date` SchemaType.

Notice above that if a property only requires a type, it can be specified using
a shorthand notation (contrast the `title` property above with the `date`
property).

Keys may also be assigned nested objects containing further key/type definitions
like the `meta` property above.  This will happen whenever a key's value is a POJO
that doesn't have a `type` property.

In these cases, Mongoose only creates actual schema paths for leaves
in the tree. (like `meta.votes` and `meta.favs` above),
and the branches do not have actual paths.  A side-effect of this is that `meta`
above cannot have its own validation.  If validation is needed up the tree, a path
needs to be created up the tree - see the [Subdocuments](subdocs.html) section
for more information on how to do this.  Also read the [Mixed](schematypes.html)
subsection of the SchemaTypes guide for some gotchas.

The permitted SchemaTypes are:

* [String](schematypes.html#strings)
* [Number](schematypes.html#numbers)
* [Date](schematypes.html#dates)
* [Buffer](schematypes.html#buffers)
* [Boolean](schematypes.html#booleans)
* [Mixed](schematypes.html#mixed)
* [ObjectId](schematypes.html#objectids)
* [Array](schematypes.html#arrays)
* [Decimal128](api/mongoose.html#mongoose_Mongoose-Decimal128)
* [Map](schematypes.html#maps)
* [UUID](schematypes.html#uuid)
* [Double](schematypes.html#double)
* [Int32](schematypes.html#int32)

Read more about [SchemaTypes here](schematypes.html).

Schemas not only define the structure of your document and casting of
properties, they also define document [instance methods](#methods),
[static Model methods](#statics), [compound indexes](#indexes),
and document lifecycle hooks called [middleware](middleware.html).

## Creating a model {#models}

To use our schema definition, we need to convert our `blogSchema` into a
[Model](models.html) we can work with.
To do so, we pass it into `mongoose.model(modelName, schema)`:

```javascript
const Blog = mongoose.model('Blog', blogSchema);
// ready to go!
```

## Ids

By default, Mongoose adds an `_id` property to your schemas.

```javascript
const schema = new Schema();

schema.path('_id'); // ObjectId { ... }
```

When you create a new document with the automatically added `_id` property, Mongoose creates a new [`_id` of type ObjectId](https://masteringjs.io/tutorials/mongoose/objectid) to your document.

```javascript
const Model = mongoose.model('Test', schema);

const doc = new Model();
doc._id instanceof mongoose.Types.ObjectId; // true
```

You can also overwrite Mongoose's default `_id` with your own `_id`.
Just be careful: Mongoose will refuse to save a top-level document that doesn't have an `_id`, so you're responsible for setting `_id` if you define your own `_id` path.

```javascript
const schema = new Schema({
  _id: Number // <-- overwrite Mongoose's default `_id`
});
const Model = mongoose.model('Test', schema);

const doc = new Model();
await doc.save(); // Throws "document must have an _id before saving"

doc._id = 1;
await doc.save(); // works
```

Mongoose also adds an `_id` property to subdocuments.
You can disable the `_id` property on your subdocuments as follows.
Mongoose does allow saving subdocuments without an `_id` property.

```javascript
const nestedSchema = new Schema(
  { name: String },
  { _id: false } // <-- disable `_id`
);
const schema = new Schema({
  subdoc: nestedSchema,
  docArray: [nestedSchema]
});
const Test = mongoose.model('Test', schema);

// Neither `subdoc` nor `docArray.0` will have an `_id`
await Test.create({
  subdoc: { name: 'test 1' },
  docArray: [{ name: 'test 2' }]
});
```

Alternatively, you can disable `_id` using the following syntax:

```javascript
const nestedSchema = new Schema({
  _id: false, // <-- disable _id
  name: String
});
```

## Instance methods {#methods}

Instances of `Models` are [documents](documents.html). Documents have
many of their own [built-in instance methods](api/document.html).
We may also define our own custom document instance methods.

```javascript
// define a schema
const animalSchema = new Schema({ name: String, type: String },
  {
  // Assign a function to the "methods" object of our animalSchema through schema options.
  // By following this approach, there is no need to create a separate TS type to define the type of the instance functions.
    methods: {
      findSimilarTypes() {
        return mongoose.model('Animal').find({ type: this.type });
      }
    }
  });

// Or, assign a function to the "methods" object of our animalSchema
animalSchema.methods.findSimilarTypes = function() {
  return mongoose.model('Animal').find({ type: this.type });
};
```

Now all of our `animal` instances have a `findSimilarTypes` method available
to them.

```javascript
const Animal = mongoose.model('Animal', animalSchema);
const dog = new Animal({ type: 'dog' });

const dogs = await dog.findSimilarTypes();
console.log(dogs); // woof
```

* Overwriting a default mongoose document method may lead to unpredictable results. See [this](api/schema.html#schema_Schema-reserved) for more details.
* The example above uses the `Schema.methods` object directly to save an instance method. You can also use the [`Schema.method()` helper](api/schema.html#schema_Schema-method).
* Do **not** declare methods using ES6 arrow functions (`=>`). Arrow functions [explicitly prevent binding `this`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/Arrow_functions#No_binding_of_this), so your method will **not** have access to the document and the above examples will not work.

## Statics {#statics}

You can also add static functions to your model. There are three equivalent
ways to add a static:

* Add a function property to the second argument of the schema-constructor (`statics`)
* Add a function property to `schema.statics`
* Call the [`Schema#static()` function](api/schema.html#schema_Schema-static)

```javascript
// define a schema
const animalSchema = new Schema({ name: String, type: String },
  {
  // Assign a function to the "statics" object of our animalSchema through schema options.
  // By following this approach, there is no need to create a separate TS type to define the type of the statics functions.
    statics: {
      findByName(name) {
        return this.find({ name: new RegExp(name, 'i') });
      }
    }
  });

// Or, Assign a function to the "statics" object of our animalSchema
animalSchema.statics.findByName = function(name) {
  return this.find({ name: new RegExp(name, 'i') });
};
// Or, equivalently, you can call `animalSchema.static()`.
animalSchema.static('findByBreed', function(breed) { return this.find({ breed }); });

const Animal = mongoose.model('Animal', animalSchema);
let animals = await Animal.findByName('fido');
animals = animals.concat(await Animal.findByBreed('Poodle'));
```

Do **not** declare statics using ES6 arrow functions (`=>`). Arrow functions [explicitly prevent binding `this`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/Arrow_functions#No_binding_of_this), so the above examples will not work because of the value of `this`.

## Query Helpers {#query-helpers}

You can also add query helper functions, which are like instance methods
but for mongoose queries. Query helper methods let you extend mongoose's
[chainable query builder API](queries.html).

```javascript
// define a schema
const animalSchema = new Schema({ name: String, type: String },
  {
  // Assign a function to the "query" object of our animalSchema through schema options.
  // By following this approach, there is no need to create a separate TS type to define the type of the query functions.
    query: {
      byName(name) {
        return this.where({ name: new RegExp(name, 'i') });
      }
    }
  });

// Or, Assign a function to the "query" object of our animalSchema
animalSchema.query.byName = function(name) {
  return this.where({ name: new RegExp(name, 'i') });
};

const Animal = mongoose.model('Animal', animalSchema);

const animals = await Animal.find().byName('fido').exec();
console.log(animals);

const animal = await Animal.findOne().byName('fido').exec();
console.log(animal);
```

## Indexes {#indexes}

MongoDB supports [secondary indexes](http://www.mongodb.com/docs/manual/indexes/).
With mongoose, we define these indexes within our `Schema` [at](api/schematype.html#schematype_SchemaType-index) [the](api/schematype.html#schematype_SchemaType-unique) [path](api/schematype.html#schematype_SchemaType-sparse) [level](api/schemadateoptions.html#schemadateoptions_SchemaDateOptions-expires) or the `schema` level.
Defining indexes at the schema level is necessary when creating
[compound indexes](https://www.mongodb.com/docs/manual/core/index-compound/).

```javascript
const animalSchema = new Schema({
  name: String,
  type: String,
  tags: { type: [String], index: true } // path level
});

animalSchema.index({ name: 1, type: -1 }); // schema level
```

See [SchemaType#index()](api/schematype.html#schematype_SchemaType-index) for other index options.

When your application starts up, Mongoose automatically calls [`createIndex`](https://www.mongodb.com/docs/manual/reference/method/db.collection.createIndex/#db.collection.createIndex) for each defined index in your schema.
Mongoose will call `createIndex` for each index sequentially, and emit an 'index' event on the model when all the `createIndex` calls succeeded or when there was an error.
While nice for development, it is recommended this behavior be disabled in production since index creation can cause a [significant performance impact](https://www.mongodb.com/docs/manual/core/index-creation/#index-build-impact-on-database-performance).
Disable the behavior by setting the `autoIndex` option of your schema to `false`, or globally on the connection by setting the option `autoIndex` to `false`.

```javascript
mongoose.connect('mongodb://user:pass@127.0.0.1:port/database', { autoIndex: false });
// or
mongoose.createConnection('mongodb://user:pass@127.0.0.1:port/database', { autoIndex: false });
// or
mongoose.set('autoIndex', false);
// or
animalSchema.set('autoIndex', false);
// or
new Schema({ /* ... */ }, { autoIndex: false });
```

Mongoose will emit an `index` event on the model when indexes are done
building or an error occurred.

```javascript
// Will cause an error because mongodb has an _id index by default that
// is not sparse
animalSchema.index({ _id: 1 }, { sparse: true });
const Animal = mongoose.model('Animal', animalSchema);

Animal.on('index', error => {
  // "_id index cannot be sparse"
  console.log(error.message);
});
```

See also the [Model#ensureIndexes](api/model.html#model_Model-ensureIndexes) method.

## Virtuals {#virtuals}

[Virtuals](api/schema.html#schema_Schema-virtual) are document properties that
you can get and set but that do not get persisted to MongoDB. The getters
are useful for formatting or combining fields, while setters are useful for
de-composing a single value into multiple values for storage.

```javascript
// define a schema
const personSchema = new Schema({
  name: {
    first: String,
    last: String
  }
});

// compile our model
const Person = mongoose.model('Person', personSchema);

// create a document
const axl = new Person({
  name: { first: 'Axl', last: 'Rose' }
});
```

Suppose you want to print out the person's full name. You could do it yourself:

```javascript
console.log(axl.name.first + ' ' + axl.name.last); // Axl Rose
```

But [concatenating](https://masteringjs.io/tutorials/fundamentals/string-concat) the first and
last name every time can get cumbersome.
And what if you want to do some extra processing on the name, like
[removing diacritics](https://www.npmjs.com/package/diacritics)? A
[virtual property getter](api/virtualtype.html#virtualtype_VirtualType-get) lets you
define a `fullName` property that won't get persisted to MongoDB.

```javascript
// That can be done either by adding it to schema options:
const personSchema = new Schema({
  name: {
    first: String,
    last: String
  }
}, {
  virtuals: {
    fullName: {
      get() {
        return this.name.first + ' ' + this.name.last;
      }
    }
  }
});

// Or by using the virtual method as following:
personSchema.virtual('fullName').get(function() {
  return this.name.first + ' ' + this.name.last;
});
```

Now, mongoose will call your getter function every time you access the
`fullName` property:

```javascript
console.log(axl.fullName); // Axl Rose
```

If you use `toJSON()` or `toObject()` Mongoose will *not* include virtuals by default.
Pass `{ virtuals: true }` to [`toJSON()`](api/document.html#document_Document-toJSON) or `toObject()` to include virtuals.

```javascript
// Convert `doc` to a POJO, with virtuals attached
doc.toObject({ virtuals: true });

// Equivalent:
doc.toJSON({ virtuals: true });
```

The above caveat for `toJSON()` also includes the output of calling [`JSON.stringify()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify) on a Mongoose document, because [`JSON.stringify()` calls `toJSON()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#Description).
To include virtuals in `JSON.stringify()` output, you can either call `toObject({ virtuals: true })` on the document before calling `JSON.stringify()`, or set the `toJSON: { virtuals: true }` option on your schema.

```javascript
// Explicitly add virtuals to `JSON.stringify()` output
JSON.stringify(doc.toObject({ virtuals: true }));

// Or, to automatically attach virtuals to `JSON.stringify()` output:
const personSchema = new Schema({
  name: {
    first: String,
    last: String
  }
}, {
  toJSON: { virtuals: true } // <-- include virtuals in `JSON.stringify()`
});
```

You can also add a custom setter to your virtual that will let you set both
first name and last name via the `fullName` virtual.

```javascript
// Again that can be done either by adding it to schema options:
const personSchema = new Schema({
  name: {
    first: String,
    last: String
  }
}, {
  virtuals: {
    fullName: {
      get() {
        return this.name.first + ' ' + this.name.last;
      },
      set(v) {
        this.name.first = v.substr(0, v.indexOf(' '));
        this.name.last = v.substr(v.indexOf(' ') + 1);
      }
    }
  }
});

// Or by using the virtual method as following:
personSchema.virtual('fullName').
  get(function() {
    return this.name.first + ' ' + this.name.last;
  }).
  set(function(v) {
    this.name.first = v.substr(0, v.indexOf(' '));
    this.name.last = v.substr(v.indexOf(' ') + 1);
  });

axl.fullName = 'William Rose'; // Now `axl.name.first` is "William"
```

Virtual property setters are applied before other validation. So the example
above would still work even if the `first` and `last` name fields were
required.

Only non-virtual properties work as part of queries and for field selection.
Since virtuals are not stored in MongoDB, you can't query with them.

You can [learn more about virtuals here](https://masteringjs.io/tutorials/mongoose/virtuals).

## Aliases {#aliases}

Aliases are a particular type of virtual where the getter and setter
seamlessly get and set another property. This is handy for saving network
bandwidth, so you can convert a short property name stored in the database
into a longer name for code readability.

```javascript
const personSchema = new Schema({
  n: {
    type: String,
    // Now accessing `name` will get you the value of `n`, and setting `name` will set the value of `n`
    alias: 'name'
  }
});

// Setting `name` will propagate to `n`
const person = new Person({ name: 'Val' });
console.log(person); // { n: 'Val' }
console.log(person.toObject({ virtuals: true })); // { n: 'Val', name: 'Val' }
console.log(person.name); // "Val"

person.name = 'Not Val';
console.log(person); // { n: 'Not Val' }
```

You can also declare aliases on nested paths. It is easier to use nested
schemas and [subdocuments](subdocs.html), but you can also declare
nested path aliases inline as long as you use the full nested path
`nested.myProp` as the alias.

```javascript acquit:gh-6671
const childSchema = new Schema({
  n: {
    type: String,
    alias: 'name'
  }
}, { _id: false });

const parentSchema = new Schema({
  // If in a child schema, alias doesn't need to include the full nested path
  c: childSchema,
  name: {
    f: {
      type: String,
      // Alias needs to include the full nested path if declared inline
      alias: 'name.first'
    }
  }
});
```

## Options {#options}

Schemas have a few configurable options which can be passed to the
constructor or to the `set` method:

```javascript
new Schema({ /* ... */ }, options);

// or

const schema = new Schema({ /* ... */ });
schema.set(option, value);
```

Valid options:

<!-- markdownlint-disable MD051 -->
* [autoIndex](#autoIndex)
* [autoCreate](#autoCreate)
* [bufferCommands](#bufferCommands)
* [bufferTimeoutMS](#bufferTimeoutMS)
* [capped](#capped)
* [collection](#collection)
* [discriminatorKey](#discriminatorKey)
* [excludeIndexes](#excludeIndexes)
* [id](#id)
* [_id](#_id)
* [minimize](#minimize)
* [read](#read)
* [writeConcern](#writeConcern)
* [shardKey](#shardKey)
* [statics](#statics)
* [strict](#strict)
* [strictQuery](#strictQuery)
* [strictRead](#strictRead)
* [toJSON](#toJSON)
* [toObject](#toObject)
* [typeKey](#typeKey)
* [validateBeforeSave](#validateBeforeSave)
* [versionKey](#versionKey)
* [optimisticConcurrency](#optimisticConcurrency)
* [collation](#collation)
* [timeseries](#timeseries)
* [selectPopulatedPaths](#selectPopulatedPaths)
* [skipVersioning](#skipVersioning)
* [timestamps](#timestamps)
* [storeSubdocValidationError](#storeSubdocValidationError)
* [collectionOptions](#collectionOptions)
* [methods](#methods)
* [query](#query-helpers)
* [autoSearchIndex](#autoSearchIndex)
* [readConcern](#readConcern)
* [defaultSort](#defaultSort)
<!-- markdownlint-enable MD051 -->

## option: autoIndex {#autoIndex}

By default, Mongoose's [`init()` function](api/model.html#model_Model-init)
creates all the indexes defined in your model's schema by calling
[`Model.createIndexes()`](api/model.html#model_Model-createIndexes)
after you successfully connect to MongoDB. Creating indexes automatically is
great for development and test environments. But index builds can also create
significant load on your production database. If you want to manage indexes
carefully in production, you can set `autoIndex` to false.

```javascript
const schema = new Schema({ /* ... */ }, { autoIndex: false });
const Clock = mongoose.model('Clock', schema);
await Clock.ensureIndexes();
```

The `autoIndex` option is set to `true` by default. You can change this
default by setting [`mongoose.set('autoIndex', false);`](api/mongoose.html#mongoose_Mongoose-set)

A common pattern is to disable `autoIndex` only in production:

```javascript
mongoose.set('autoIndex', process.env.NODE_ENV !== 'production');
```

## option: autoCreate {#autoCreate}

Before Mongoose builds indexes, it calls `Model.createCollection()` to create the underlying collection in MongoDB by default.
Calling `createCollection()` sets the [collection's default collation](https://thecodebarbarian.com/a-nodejs-perspective-on-mongodb-34-collations) based on the [collation option](#collation) and establishes the collection as
a capped collection if you set the [`capped` schema option](#capped).

You can disable this behavior by setting `autoCreate` to `false` using [`mongoose.set('autoCreate', false)`](api/mongoose.html#mongoose_Mongoose-set).
Like `autoIndex`, `autoCreate` is helpful for development and test environments, but you may want to disable it for production to avoid unnecessary database calls.

Unfortunately, `createCollection()` cannot change an existing collection.
For example, if you add `capped: { size: 1024 }` to your schema and the existing collection is not capped, `createCollection()` will **not** overwrite the existing collection.
That is because the MongoDB server does not allow changing a collection's options without dropping the collection first.

```javascript
const schema = new Schema({ name: String }, {
  autoCreate: false,
  capped: { size: 1024 }
});
const Test = mongoose.model('Test', schema);

// No-op if collection already exists, even if the collection is not capped.
// This means that `capped` won't be applied if the 'tests' collection already exists.
await Test.createCollection();
```

## option: bufferCommands {#bufferCommands}

By default, mongoose buffers commands when the connection goes down until
the driver manages to reconnect. To disable buffering, set `bufferCommands`
to false.

```javascript
const schema = new Schema({ /* ... */ }, { bufferCommands: false });
```

The schema `bufferCommands` option overrides the global `bufferCommands` option.

```javascript
mongoose.set('bufferCommands', true);
// Schema option below overrides the above, if the schema option is set.
const schema = new Schema({ /* ... */ }, { bufferCommands: false });
```

## option: bufferTimeoutMS {#bufferTimeoutMS}

If `bufferCommands` is on, this option sets the maximum amount of time Mongoose buffering will wait before
throwing an error. If not specified, Mongoose will use 10000 (10 seconds).

```javascript
// If an operation is buffered for more than 1 second, throw an error.
const schema = new Schema({ /* ... */ }, { bufferTimeoutMS: 1000 });
```

## option: capped {#capped}

Mongoose supports MongoDBs [capped](https://www.mongodb.com/docs/manual/core/capped-collections/)
collections. To specify the underlying MongoDB collection be `capped`, set
the `capped` option to the maximum size of the collection in
[bytes](https://www.mongodb.com/docs/manual/core/capped-collections/#create-a-capped-collection).

```javascript
new Schema({ /* ... */ }, { capped: 1024 });
```

The `capped` option may also be set to an object if you want to pass
additional options like [max](https://www.mongodb.com/docs/manual/core/capped-collections/#change-the-maximum-number-of-documents-in-a-capped-collection).
In this case you must explicitly pass the `size` option, which is required.

```javascript
new Schema({ /* ... */ }, { capped: { size: 1024, max: 1000, autoIndexId: true } });
```

## option: collection {#collection}

Mongoose by default produces a collection name by passing the model name to
the `utils.toCollectionName` method.
This method pluralizes the name. Set this option if you need a different name
for your collection.

```javascript
const dataSchema = new Schema({ /* ... */ }, { collection: 'data' });
```

## option: discriminatorKey {#discriminatorKey}

When you define a [discriminator](discriminators.html), Mongoose adds a path to your
schema that stores which discriminator a document is an instance of. By default, Mongoose
adds an `__t` path, but you can set `discriminatorKey` to overwrite this default.

```javascript
const baseSchema = new Schema({}, { discriminatorKey: 'type' });
const BaseModel = mongoose.model('Test', baseSchema);

const personSchema = new Schema({ name: String });
const PersonModel = BaseModel.discriminator('Person', personSchema);

const doc = new PersonModel({ name: 'James T. Kirk' });
// Without `discriminatorKey`, Mongoose would store the discriminator
// key in `__t` instead of `type`
doc.type; // 'Person'
```

## option: excludeIndexes {#excludeIndexes}

When `excludeIndexes` is `true`, Mongoose will not create indexes from the given subdocument schema.
This option only works when the schema is used in a subdocument path or document array path, Mongoose ignores this option if set on the top-level schema for a model.
Defaults to `false`.

```javascript
const childSchema1 = Schema({
  name: { type: String, index: true }
});

const childSchema2 = Schema({
  name: { type: String, index: true }
}, { excludeIndexes: true });

// Mongoose will create an index on `child1.name`, but **not** `child2.name`, because `excludeIndexes`
// is true on `childSchema2`
const User = new Schema({
  name: { type: String, index: true },
  child1: childSchema1,
  child2: childSchema2
});
```

## option: id {#id}

Mongoose assigns each of your schemas an `id` virtual getter by default
which returns the document's `_id` field cast to a string, or in the case of
ObjectIds, its hexString. If you don't want an `id` getter added to your
schema, you may disable it by passing this option at schema construction time.

```javascript
// default behavior
const schema = new Schema({ name: String });
const Page = mongoose.model('Page', schema);
const p = new Page({ name: 'mongodb.org' });
console.log(p.id === p._id.toString()); // true

// disabled id
const noIdSchema = new Schema({ name: String }, { id: false });
const PageWithoutId = mongoose.model('PageWithoutId', noIdSchema);
const page = new PageWithoutId({ name: 'mongodb.org' });
console.log(page.id); // undefined
console.log(page._id instanceof mongoose.Types.ObjectId); // true
```

## option: _id {#_id}

Mongoose assigns each of your schemas an `_id` field by default if one
is not passed into the [Schema](api/schema.html#schema_Schema) constructor.
The type assigned is an [ObjectId](api/schema.html#schema_Schema-Types)
to coincide with MongoDB's default behavior. If you don't want an `_id`
added to your schema at all, you may disable it using this option.

You can **only** use this option on subdocuments. Mongoose can't
save a document without knowing its id, so you will get an error if
you try to save a document without an `_id`.

```javascript
// default behavior
const schema = new Schema({ name: String });
const Page = mongoose.model('Page', schema);
const p = new Page({ name: 'mongodb.org' });
console.log(p); // { _id: '50341373e894ad16347efe01', name: 'mongodb.org' }

// disabled _id
const childSchema = new Schema({ name: String }, { _id: false });
const parentSchema = new Schema({ children: [childSchema] });

const Model = mongoose.model('Model', parentSchema);

const doc = await Model.create({ children: [{ name: 'Luke' }] });
// doc.children[0]._id will be undefined
```

## option: minimize {#minimize}

Mongoose will, by default, "minimize" schemas by removing empty objects.

```javascript
const schema = new Schema({ name: String, inventory: {} });
const Character = mongoose.model('Character', schema);

// will store `inventory` field if it is not empty
const frodo = new Character({ name: 'Frodo', inventory: { ringOfPower: 1 } });
await frodo.save();
let doc = await Character.findOne({ name: 'Frodo' }).lean();
doc.inventory; // { ringOfPower: 1 }

// will not store `inventory` field if it is empty
const sam = new Character({ name: 'Sam', inventory: {} });
await sam.save();
doc = await Character.findOne({ name: 'Sam' }).lean();
doc.inventory; // undefined
```

This behavior can be overridden by setting `minimize` option to `false`. It
will then store empty objects.

```javascript
const schema = new Schema({ name: String, inventory: {} }, { minimize: false });
const Character = mongoose.model('Character', schema);

// will store `inventory` if empty
const sam = new Character({ name: 'Sam', inventory: {} });
await sam.save();
doc = await Character.findOne({ name: 'Sam' }).lean();
doc.inventory; // {}
```

To check whether an object is empty, you can use the `$isEmpty()` helper:

```javascript
const sam = new Character({ name: 'Sam', inventory: {} });
sam.$isEmpty('inventory'); // true

sam.inventory.barrowBlade = 1;
sam.$isEmpty('inventory'); // false
```

## option: read {#read}

Allows setting [query#read](api/query.html#query_Query-read) options at the
schema level, providing us a way to apply default
[ReadPreferences](http://www.mongodb.com/docs/manual/applications/replication/#replica-set-read-preference)
to all queries derived from a model.

```javascript
const schema = new Schema({ /* ... */ }, { read: 'primary' });            // also aliased as 'p'
const schema = new Schema({ /* ... */ }, { read: 'primaryPreferred' });   // aliased as 'pp'
const schema = new Schema({ /* ... */ }, { read: 'secondary' });          // aliased as 's'
const schema = new Schema({ /* ... */ }, { read: 'secondaryPreferred' }); // aliased as 'sp'
const schema = new Schema({ /* ... */ }, { read: 'nearest' });            // aliased as 'n'
```

The alias of each pref is also permitted so instead of having to type out
'secondaryPreferred' and getting the spelling wrong, we can simply pass 'sp'.

The read option also allows us to specify *tag sets*. These tell the
[driver](https://github.com/mongodb/node-mongodb-native/) from which members
of the replica-set it should attempt to read. Read more about tag sets
in the [MongoDB documentation on replica set tag sets](https://www.mongodb.com/docs/manual/core/read-preference-tags/#std-label-replica-set-read-preference-tag-sets) and
in the [MongoDB core documentation on read preference](https://www.mongodb.com/docs/manual/core/read-preference).

```javascript
const schema = new Schema({ /* ... */ }, { read: ['nearest', [{ disk: 'ssd' }]] });
mongoose.model('JellyBean', schema);
```

## option: writeConcern {#writeConcern}

Allows setting [write concern](https://www.mongodb.com/docs/manual/reference/write-concern/)
at the schema level.

```javascript
const schema = new Schema({ name: String }, {
  writeConcern: {
    w: 'majority',
    j: true,
    wtimeout: 1000
  }
});
```

## option: shardKey {#shardKey}

The `shardKey` option is used when we have a [sharded MongoDB architecture](https://www.mongodb.com/docs/manual/sharding/).
Each sharded collection is given a shard key which must be present in all
insert/update operations. We just need to set this schema option to the same
shard key and we’ll be all set.

```javascript
new Schema({ /* ... */ }, { shardKey: { tag: 1, name: 1 } });
```

*Note that Mongoose does not send the `shardcollection` command for you. You
must configure your shards yourself.*

## option: strict {#strict}

The strict option, (enabled by default), ensures that values passed to our
model constructor that were not specified in our schema do not get saved to
the db.

```javascript
const thingSchema = new Schema({ /* ... */ });
const Thing = mongoose.model('Thing', thingSchema);
const thing = new Thing({ iAmNotInTheSchema: true });
await thing.save(); // iAmNotInTheSchema is not saved to the db

const looseSchema = new Schema({ /* ... */ }, { strict: false });
const LooseThing = mongoose.model('LooseThing', looseSchema);
const looseThing = new LooseThing({ iAmNotInTheSchema: true });
await looseThing.save(); // iAmNotInTheSchema is saved to the db
```

This also affects the use of `doc.set()` to set a property value.

```javascript
const thingSchema = new Schema({ /* ... */ });
const Thing = mongoose.model('Thing', thingSchema);
const thing = new Thing;
thing.set('iAmNotInTheSchema', true);
thing.save(); // iAmNotInTheSchema is not saved to the db
```

This value can be overridden at the model instance level by passing a second
boolean argument:

```javascript
const Thing = mongoose.model('Thing');
const doc = { iAmNotInTheSchema: true };
const strictThing = new Thing(doc, true); // enables strict mode
const looseThing = new Thing(doc, false); // disables strict mode
```

The `strict` option may also be set to `"throw"` which will cause errors
to be produced instead of dropping the bad data.

*NOTE: Any key/val set on the instance that does not exist in your schema
is always ignored, regardless of schema option.*

```javascript
const thingSchema = new Schema({ /* ... */ });
const Thing = mongoose.model('Thing', thingSchema);
const thing = new Thing;
thing.iAmNotInTheSchema = true;
thing.save(); // iAmNotInTheSchema is never saved to the db
```

## option: strictQuery {#strictQuery}

Mongoose supports a separate `strictQuery` option to avoid strict mode for query filters.
This is because empty query filters cause Mongoose to return all documents in the model, which can cause issues.

```javascript
const mySchema = new Schema({ field: Number }, { strictQuery: true });
const MyModel = mongoose.model('Test', mySchema);
// Mongoose will filter out `notInSchema: 1` because `strictQuery: true`, meaning this query will return
// _all_ documents in the 'tests' collection
MyModel.find({ notInSchema: 1 });
```

The `strict` option does apply to updates.
The `strictQuery` option is **just** for query filters.

```javascript
// Mongoose will strip out `notInSchema` from the update if `strict` is
// not `false`
MyModel.updateMany({}, { $set: { notInSchema: 1 } });
```

Mongoose has a separate `strictQuery` option to toggle strict mode for the `filter` parameter to queries.

```javascript
const mySchema = new Schema({ field: Number }, {
  strict: true,
  strictQuery: false // Turn off strict mode for query filters
});
const MyModel = mongoose.model('Test', mySchema);
// Mongoose will not strip out `notInSchema: 1` because `strictQuery` is false
MyModel.find({ notInSchema: 1 });
```

Note the difference between the two settings for filter paths that aren't in the schema.
With `strictQuery: false`, Mongoose leaves the path in the filter as-is and does **not** cast the value.
The server will only return documents where `notInSchema` is stored as `1`, so the query typically matches no documents.
With `strictQuery: true`, Mongoose silently removes the path from the filter, so the query may match more documents than intended.
With `strictQuery: 'throw'`, Mongoose throws a `StrictModeError` instead.

```javascript
await MyModel.create({ field: 42 });

// Matches 0 documents with `strictQuery: false`, the default: Mongoose sends
// `{ notInSchema: 1 }` to the server as-is, and no document has that property.
await MyModel.find({ notInSchema: 1 });

// Matches _all_ documents with `strictQuery: true`: Mongoose strips out
// `notInSchema: 1`, leaving an empty filter `{}`.
await MyModel.find({ notInSchema: 1 }).setOptions({ strictQuery: true });
```

In general, we do **not** recommend passing user-defined objects as query filters:

```javascript
// Don't do this!
const docs = await MyModel.find(req.query);

// Do this instead:
const docs = await MyModel.find({ name: req.query.name, age: req.query.age }).setOptions({ sanitizeFilter: true });
```

In Mongoose 7, `strictQuery` is `false` by default.
However, you can override this behavior globally:

```javascript
// Set `strictQuery` to `true` to omit unknown fields in queries.
mongoose.set('strictQuery', true);
```

## option: strictRead {#strictRead}

The `strict` option controls what Mongoose does with fields that aren't in your schema when you write.
The `strictRead` option controls what Mongoose does with those fields when it hydrates a document from MongoDB.

By default, `strictRead` is `false`, so Mongoose keeps fields that are in MongoDB but not in your schema.

```javascript
const userSchema = new Schema({ name: String });
const User = mongoose.model('User', userSchema);

// Suppose the stored document is `{ name: 'Val', legacyRole: 'admin' }`
const user = await User.findOne({ name: 'Val' });
user.get('legacyRole'); // 'admin'
```

Set `strictRead` to `true` to make Mongoose strip fields that aren't in your schema.

```javascript
const userSchema = new Schema({ name: String }, { strictRead: true });
const User = mongoose.model('User', userSchema);

const user = await User.findOne({ name: 'Val' });
user.get('legacyRole'); // undefined
```

Set `strictRead` to `'throw'` to make Mongoose throw a `StrictModeError` instead.

```javascript
const userSchema = new Schema({ name: String }, { strictRead: 'throw' });
const User = mongoose.model('User', userSchema);

// Throws "StrictModeError: Field `legacyRole` is not in schema and strictRead is set to throw."
await User.findOne({ name: 'Val' });
```

You can also set the default `strictRead` mode for all schemas.
The schema-level option overrides the global option.

```javascript
mongoose.set('strictRead', true);
```

## option: toJSON {#toJSON}

<!-- markdownlint-disable MD051 -->
Exactly the same as the [toObject](#toObject) option but only applies when
the document's [`toJSON` method](https://thecodebarbarian.com/what-is-the-tojson-function-in-javascript.html) is called.
<!-- markdownlint-enable MD051 -->

```javascript
const schema = new Schema({ name: String });
schema.path('name').get(function(v) {
  return v + ' is my name';
});
schema.set('toJSON', { getters: true, virtuals: false });
const M = mongoose.model('Person', schema);
const m = new M({ name: 'Max Headroom' });
console.log(m.toObject()); // { _id: 504e0cd7dd992d9be2f20b6f, name: 'Max Headroom' }
console.log(m.toJSON()); // { _id: 504e0cd7dd992d9be2f20b6f, name: 'Max Headroom is my name' }
// since we know toJSON is called whenever a js object is stringified:
console.log(JSON.stringify(m)); // { "_id": "504e0cd7dd992d9be2f20b6f", "name": "Max Headroom is my name" }
```

To see all available `toJSON/toObject` options, read [this](api/document.html#document_Document-toObject).

## option: toObject {#toObject}

Documents have a [toObject](api/document.html#document_Document-toObject) method
which converts the mongoose document into a plain JavaScript object. This
method accepts a few options. Instead of applying these options on a
per-document basis, we may declare the options at the schema level and have
them applied to all of the schema's documents by default.

To have all virtuals show up in your `console.log` output, set the
`toObject` option to `{ getters: true }`:

```javascript
const schema = new Schema({ name: String });
schema.path('name').get(function(v) {
  return v + ' is my name';
});
schema.set('toObject', { getters: true });
const M = mongoose.model('Person', schema);
const m = new M({ name: 'Max Headroom' });
console.log(m); // { _id: 504e0cd7dd992d9be2f20b6f, name: 'Max Headroom is my name' }
```

To see all available `toObject` options, read [this](api/document.html#document_Document-toObject).

## option: typeKey {#typeKey}

By default, if you have an object with key 'type' in your schema, mongoose
will interpret it as a type declaration.

```javascript
// Mongoose interprets this as 'loc is a String'
const schema = new Schema({ loc: { type: String, coordinates: [Number] } });
```

However, for applications like [geoJSON](http://www.mongodb.com/docs/manual/reference/geojson/),
the 'type' property is important. If you want to control which key mongoose
uses to find type declarations, set the 'typeKey' schema option.

```javascript
const schema = new Schema({
  // Mongoose interprets this as 'loc is an object with 2 keys, type and coordinates'
  loc: { type: String, coordinates: [Number] },
  // Mongoose interprets this as 'name is a String'
  name: { $type: String }
}, { typeKey: '$type' }); // A '$type' key means this object is a type declaration
```

## option: validateBeforeSave {#validateBeforeSave}

By default, documents are automatically validated before they are saved to
the database. This is to prevent saving an invalid document. If you want to
handle validation manually, and be able to save objects which don't pass
validation, you can set `validateBeforeSave` to false.

```javascript
const schema = new Schema({ name: String });
schema.set('validateBeforeSave', false);
schema.path('name').validate(function(value) {
  return value != null;
});
const M = mongoose.model('Person', schema);
const m = new M({ name: null });
try {
  await m.validate();
} catch (err) {
  console.log(err); // Will tell you that null is not allowed.
}
await m.save(); // Succeeds despite being invalid
```

## option: versionKey {#versionKey}

The `versionKey` is a property set on each document when first created by
Mongoose. This keys value contains the internal
[revision](http://aaronheckmann.blogspot.com/2012/06/mongoose-v3-part-1-versioning.html)
of the document. The `versionKey` option is a string that represents the
path to use for versioning. The default is `__v`. If this conflicts with
your application you can configure as such:

```javascript
const schema = new Schema({ name: 'string' });
const Thing = mongoose.model('Thing', schema);
const thing = new Thing({ name: 'mongoose v3' });
await thing.save(); // { __v: 0, name: 'mongoose v3' }

// customized versionKey
new Schema({ /* ... */ }, { versionKey: '_somethingElse' })
const Thing = mongoose.model('Thing', schema);
const thing = new Thing({ name: 'mongoose v3' });
thing.save(); // { _somethingElse: 0, name: 'mongoose v3' }
```

Note that Mongoose's default versioning is **not** a full [optimistic concurrency](https://en.wikipedia.org/wiki/Optimistic_concurrency_control)
solution. Mongoose's default versioning only operates on arrays as shown below.

```javascript
// 2 copies of the same document
const doc1 = await Model.findOne({ _id });
const doc2 = await Model.findOne({ _id });

// Delete first 3 comments from `doc1`
doc1.comments.splice(0, 3);
await doc1.save();

// The below `save()` will throw a VersionError, because you're trying to
// modify the comment at index 1, and the above `splice()` removed that
// comment.
doc2.set('comments.1.body', 'new comment');
await doc2.save();
```

<!-- markdownlint-disable MD051 -->
If you need optimistic concurrency support for `save()`, you can set the [`optimisticConcurrency` option](#optimisticConcurrency).
<!-- markdownlint-enable MD051 -->

Document versioning can also be disabled by setting the `versionKey` to
`false`.
*DO NOT disable versioning unless you [know what you are doing](http://aaronheckmann.blogspot.com/2012/06/mongoose-v3-part-1-versioning.html).*

```javascript
new Schema({ /* ... */ }, { versionKey: false });
const Thing = mongoose.model('Thing', schema);
const thing = new Thing({ name: 'no versioning please' });
thing.save(); // { name: 'no versioning please' }
```

Mongoose *only* updates the version key when you use [`save()`](api/document.html#document_Document-save).
If you use `update()`, `findOneAndUpdate()`, etc. Mongoose will **not**
update the version key. As a workaround, you can use the below middleware.

```javascript
schema.pre('findOneAndUpdate', function() {
  const update = this.getUpdate();
  if (update.__v != null) {
    delete update.__v;
  }
  const keys = ['$set', '$setOnInsert'];
  for (const key of keys) {
    if (update[key] != null && update[key].__v != null) {
      delete update[key].__v;
      if (Object.keys(update[key]).length === 0) {
        delete update[key];
      }
    }
  }
  update.$inc = update.$inc || {};
  update.$inc.__v = 1;
});
```

## option: optimisticConcurrency {#optimisticConcurrency}

[Optimistic concurrency](https://en.wikipedia.org/wiki/Optimistic_concurrency_control) is a strategy to ensure
the document you're updating didn't change between when you loaded it using `find()` or `findOne()`, and when
you update it using `save()`.

For example, suppose you have a `House` model that contains a list of `photos`, and a `status` that represents
whether this house shows up in searches. Suppose that a house that has status `'APPROVED'` must have at least
two `photos`. You might implement the logic of approving a house document as shown below:

```javascript
async function markApproved(id) {
  const house = await House.findOne({ _id });
  if (house.photos.length < 2) {
    throw new Error('House must have at least two photos!');
  }

  house.status = 'APPROVED';
  await house.save();
}
```

The `markApproved()` function looks right in isolation, but there might be a potential issue: what if another
function removes the house's photos between the `findOne()` call and the `save()` call? For example, the below
code will succeed:

```javascript
const house = await House.findOne({ _id });
if (house.photos.length < 2) {
  throw new Error('House must have at least two photos!');
}

const house2 = await House.findOne({ _id });
house2.photos = [];
await house2.save();

// Marks the house as 'APPROVED' even though it has 0 photos!
house.status = 'APPROVED';
await house.save();
```

If you set the `optimisticConcurrency` option on the `House` model's schema, the above script will throw an
error.

```javascript
const House = mongoose.model('House', Schema({
  status: String,
  photos: [String]
}, { optimisticConcurrency: true }));

const house = await House.findOne({ _id });
if (house.photos.length < 2) {
  throw new Error('House must have at least two photos!');
}

const house2 = await House.findOne({ _id });
house2.photos = [];
await house2.save();

// Throws 'VersionError: No matching document found for id "..." version 0'
house.status = 'APPROVED';
await house.save();
```

You can also set `optimisticConcurrency` to an array of field names to only use optimistic concurrency when one of those fields is modified.
Note that setting `optimisticConcurrency` to an array of field names **replaces the default array versioning behavior**.
For example, if you set `optimisticConcurrency: ['status']`, Mongoose will only throw a `VersionError` if `status` is modified concurrently, and will **not** throw a `VersionError` if an array like `photos` is modified concurrently.

```javascript
const House = mongoose.model('House', Schema({
  status: String,
  photos: [String]
}, { optimisticConcurrency: ['status'] }));
```

You can also set `optimisticConcurrency` to an object with an `exclude` property to exclude certain fields from optimistic concurrency.
This enables optimistic concurrency for all fields except the excluded fields, while still replacing default array versioning behavior.

```javascript
const House = mongoose.model('House', Schema({
  status: String,
  photos: [String],
  rawResult: Object // Exclude from optimistic concurrency
}, { optimisticConcurrency: { exclude: ['rawResult'] } }));
```

## option: collation {#collation}

Sets a default [collation](https://www.mongodb.com/docs/manual/reference/collation/)
for every query and aggregation. [Here's a beginner-friendly overview of collations](http://thecodebarbarian.com/a-nodejs-perspective-on-mongodb-34-collations).

```javascript
const schema = new Schema({
  name: String
}, { collation: { locale: 'en_US', strength: 1 } });

const MyModel = db.model('MyModel', schema);

MyModel.create([{ name: 'val' }, { name: 'Val' }]).
  then(() => {
    return MyModel.find({ name: 'val' });
  }).
  then((docs) => {
    // `docs` will contain both docs, because `strength: 1` means
    // MongoDB will ignore case when matching.
  });
```

## option: timeseries {#timeseries}

If you set the `timeseries` option on a schema, Mongoose will create a [timeseries collection](https://www.mongodb.com/docs/manual/core/timeseries-collections/) for any model that you create from that schema.

```javascript
const schema = Schema({ name: String, timestamp: Date, metadata: Object }, {
  timeseries: {
    timeField: 'timestamp',
    metaField: 'metadata',
    granularity: 'hours'
  },
  autoCreate: false,
  expireAfterSeconds: 86400
});

// `Test` collection will be a timeseries collection
const Test = db.model('Test', schema);
// Explicitly create the collection if `autoCreate` is false. You need to
// create the collection before using it - if you insert a document before
// creating the collection, MongoDB will create a normal collection without
// timeseries.
await Test.createCollection();
```

## option: skipVersioning {#skipVersioning}

`skipVersioning` allows excluding paths from versioning (i.e., the internal
revision will not be incremented even if these paths are updated). DO NOT
do this unless you know what you're doing. For subdocuments, include this
on the parent document using the fully qualified path.

```javascript
new Schema({ /* ... */ }, { skipVersioning: { dontVersionMe: true } });
thing.dontVersionMe.push('hey');
thing.save(); // version is not incremented
```

## option: timestamps {#timestamps}

The `timestamps` option tells Mongoose to assign `createdAt` and `updatedAt` fields
to your schema. The type assigned is [Date](schematypes.html#dates).

By default, the names of the fields are `createdAt` and `updatedAt`. Customize
the field names by setting `timestamps.createdAt` and `timestamps.updatedAt`.

The way `timestamps` works under the hood is:

* If you create a new document, mongoose simply sets `createdAt`, and `updatedAt` to the time of creation.
* If you update a document, mongoose will add `updatedAt` to the `$set` object.
* If you set `upsert: true` on an update operation, mongoose will use [`$setOnInsert`](https://www.mongodb.com/docs/manual/reference/operator/update/setOnInsert/) operator to add `createdAt` to the document in case the `upsert` operation resulted into a new inserted document.

```javascript
const thingSchema = new Schema({ /* ... */ }, { timestamps: { createdAt: 'created_at' } });
const Thing = mongoose.model('Thing', thingSchema);
const thing = new Thing();
await thing.save(); // `created_at` & `updatedAt` will be included

// With updates, Mongoose will add `updatedAt` to `$set`
await Thing.updateOne({}, { $set: { name: 'Test' } });

// If you set upsert: true, Mongoose will add `created_at` to `$setOnInsert` as well
await Thing.findOneAndUpdate({}, { $set: { name: 'Test2' } });

// Mongoose also adds timestamps to bulkWrite() operations
// See https://mongoosejs.com/docs/api/model.html#model_Model-bulkWrite
await Thing.bulkWrite([
  {
    insertOne: {
      document: {
        name: 'Jean-Luc Picard',
        ship: 'USS Stargazer'
      // Mongoose will add `created_at` and `updatedAt`
      }
    }
  },
  {
    updateOne: {
      filter: { name: 'Jean-Luc Picard' },
      update: {
        $set: {
          ship: 'USS Enterprise'
        // Mongoose will add `updatedAt`
        }
      }
    }
  }
]);
```

By default, Mongoose uses `new Date()` to get the current time.
If you want to overwrite the function
Mongoose uses to get the current time, you can set the
`timestamps.currentTime` option. Mongoose will call the
`timestamps.currentTime` function whenever it needs to get
the current time.

```javascript
const schema = Schema({
  createdAt: Number,
  updatedAt: Number,
  name: String
}, {
  // Make Mongoose use Unix time (seconds since Jan 1, 1970)
  timestamps: { currentTime: () => Math.floor(Date.now() / 1000) }
});
```

## option: pluginTags {#pluginTags}

Mongoose supports defining global plugins, plugins that apply to all schemas.

```javascript
// Add a `meta` property to all schemas
mongoose.plugin(function myPlugin(schema) {
  schema.add({ meta: {} });
});
```

Sometimes, you may only want to apply a given plugin to some schemas.
In that case, you can add `pluginTags` to a schema:

```javascript
const schema1 = new Schema({
  name: String
}, { pluginTags: ['useMetaPlugin'] });

const schema2 = new Schema({
  name: String
});
```

If you call `plugin()` with a `tags` option, Mongoose will only apply that plugin to schemas that have a matching entry in `pluginTags`.

```javascript
// Add a `meta` property to all schemas
mongoose.plugin(function myPlugin(schema) {
  schema.add({ meta: {} });
}, { tags: ['useMetaPlugin'] });
```

## option: selectPopulatedPaths {#selectPopulatedPaths}

By default, Mongoose will automatically `select()` any populated paths for
you, unless you explicitly exclude them.

```javascript
const bookSchema = new Schema({
  title: 'String',
  author: { type: 'ObjectId', ref: 'Person' }
});
const Book = mongoose.model('Book', bookSchema);

// By default, Mongoose will add `author` to the below `select()`.
await Book.find().select('title').populate('author');

// In other words, the below query is equivalent to the above
await Book.find().select('title author').populate('author');
```

To opt out of selecting populated fields by default, set `selectPopulatedPaths`
to `false` in your schema.

```javascript
const bookSchema = new Schema({
  title: 'String',
  author: { type: 'ObjectId', ref: 'Person' }
}, { selectPopulatedPaths: false });
const Book = mongoose.model('Book', bookSchema);

// Because `selectPopulatedPaths` is false, the below doc will **not**
// contain an `author` property.
const doc = await Book.findOne().select('title').populate('author');
```

## option: storeSubdocValidationError {#storeSubdocValidationError}

For legacy reasons, when there is a validation error in subpath of a
single nested schema, Mongoose will record that there was a validation error
in the single nested schema path as well. For example:

```javascript
const childSchema = new Schema({ name: { type: String, required: true } });
const parentSchema = new Schema({ child: childSchema });

const Parent = mongoose.model('Parent', parentSchema);

// Will contain an error for both 'child.name' _and_ 'child'
const err = await new Parent({ child: {} }).validate().catch(err => err);
err.errors;
```

Set the `storeSubdocValidationError` to `false` on the child schema to make
Mongoose only reports the parent error.

```javascript
const childSchema = new Schema({
  name: { type: String, required: true }
}, { storeSubdocValidationError: false }); // <-- set on the child schema
const parentSchema = new Schema({ child: childSchema });

const Parent = mongoose.model('Parent', parentSchema);

// Will only contain an error for 'child.name'
const err = await new Parent({ child: {} }).validate().catch(err => err);
err.errors;
```

## option: collectionOptions {#collectionOptions}

Options like [`collation`](#collation) and [`capped`](#capped) affect the options Mongoose passes to MongoDB when creating a new collection.
Mongoose schemas support most [MongoDB `createCollection()` options](https://www.mongodb.com/docs/manual/reference/method/db.createCollection/), but not all.
You can use the `collectionOptions` option to set any `createCollection()` options; Mongoose will use `collectionOptions` as the default values when calling `createCollection()` for your schema.

```javascript
const schema = new Schema({ name: String }, {
  autoCreate: false,
  collectionOptions: {
    capped: true,
    max: 1000
  }
});
const Test = mongoose.model('Test', schema);

// Equivalent to `createCollection({ capped: true, max: 1000 })`
await Test.createCollection();
```

## option: autoSearchIndex {#autoSearchIndex}

<!-- markdownlint-disable MD051 -->
Similar to [`autoIndex`](#autoIndex), except for automatically creates any [Atlas search indexes](https://www.mongodb.com/docs/atlas/atlas-search/create-index/) defined in your schema.
Unlike `autoIndex`, this option defaults to false.
<!-- markdownlint-enable MD051 -->

Mongoose supports both text search and vector search indexes.
For text search, use `mappings` to define which fields to index.
For vector search, set `type: 'vectorSearch'` and define vector fields.

```javascript
// Text search index
const schema = new Schema({ name: String, description: String }, { autoSearchIndex: true });
schema.searchIndex({
  name: 'text-search-index',
  definition: { mappings: { dynamic: true } }
});

// Vector search index for semantic search
const movieSchema = new Schema({
  title: String,
  plot_embedding: [Number]  // Vector embeddings
}, { autoSearchIndex: true });

movieSchema.searchIndex({
  name: 'vector-search-index',
  type: 'vectorSearch',
  definition: {
    fields: [{
      type: 'vector',
      path: 'plot_embedding',
      numDimensions: 1536,  // Match your embedding model dimensions
      similarity: 'cosine'
    }]
  }
});
// Will automatically attempt to create both search indexes.
const Movie = mongoose.model('Movie', movieSchema);
```

For more information, see our [Atlas Search](atlas-search.html) and [Atlas Vector Search](atlas-vector-search.html) guides.

## option: readConcern {#readConcern}

<!-- markdownlint-disable MD051 -->
[Read concerns](https://www.mongodb.com/docs/manual/reference/read-concern/) are similar to [`writeConcern`](#writeConcern), but for read operations like `find()` and `findOne()`.
To set a default `readConcern`, pass the `readConcern` option to the schema constructor as follows.
<!-- markdownlint-enable MD051 -->

```javascript
const eventSchema = new mongoose.Schema(
  { name: String },
  {
    readConcern: { level: 'available' } // <-- set default readConcern for all queries
  }
);
```

## option: defaultSort {#defaultSort}

Sets the sort order for queries that don't specify a sort, so you can define a model's usual ordering once.
`defaultSort` accepts anything that [`Query.prototype.sort()`](api/query.html#Query.prototype.sort()) accepts, except:

1. `$meta` sorts like `{ score: { $meta: 'textScore' } }`, because MongoDB throws an error on `$meta` sorts for queries that don't use `$text`.
2. Empty sorts: `{}`, `[]`, `new Map()`, whitespace-only strings, because those would translate to no sort. `defaultSort: null` or `false` is allowed to disable default sort for discriminators.

```javascript
const schema = new Schema({ name: String }, {
  timestamps: true,
  defaultSort: { createdAt: -1, _id: -1 }
});
const Item = mongoose.model('Item', schema);

// Sorted by `{ createdAt: -1, _id: -1 }`
await Item.find({ name: 'test' });

// An explicit sort replaces `defaultSort` entirely, Mongoose does **not** append
// the default as a tie-breaker. Sorted by `{ name: 1 }`.
await Item.find().sort({ name: 1 });

// Satisfies `findAndCount()`'s `sort` requirement. `limit` is still required.
const [items, total] = await Item.findAndCount({}, null, { limit: 20 });

// Call `sort(null)` or `sort({})` to run an individual query with no sort.
await Item.find().sort(null);
await Item.find({}, null, { sort: null });
```

Like `sort(null)`, `sort(undefined)` and `{ sort: undefined }` run the query with no sort.
If you pass an optional sort to a query, like `{ sort: req.query.sort }`, omit the `sort` key when there is no sort to use the `defaultSort`.
`findAndCount()` throws an error if `sort` is explicitly empty, like `{ sort: undefined }`, because pagination without a sort can return inconsistent results.

`defaultSort` applies to `find()`, `findOne()`, `findOneAndUpdate()`, `findOneAndReplace()`, and `findOneAndDelete()`, including the queries that [`populate()`](populate.html) executes.
It does not apply to `countDocuments()`, `estimatedDocumentCount()`, `distinct()`, `deleteOne()`, `deleteMany()`, `updateOne()`, `replaceOne()`, `updateMany()`, `exists()`, `bulkWrite()`, or aggregations.
`updateOne()` and `replaceOne()` are explicitly excluded for MongoDB server compatibility: MongoDB only supports `sort` for `updateOne()` and `replaceOne()` starting in MongoDB 8.0, and older versions throw an error if `sort` is set.
If you need `updateOne()` or `replaceOne()` to respect a sort order on MongoDB 8.0 or later, call `sort()` explicitly.
Mongoose applies `defaultSort` after pre middleware, so middleware that calls `sort()` overrides `defaultSort`.
You can also use `defaultSort` on a discriminator schema to override, or disable with `false` or `null`, the base schema's `defaultSort`.

The ref model's `defaultSort` affects `populate()` as follows:

* Populated arrays of refs, like `children: [{ type: ObjectId, ref: 'Child' }]`, keep the order of the ids stored in the array. Pass explicit `options: { sort }` to `populate()` to reorder them.
* [Populated virtuals](populate.html#populate-virtuals) are sorted by `defaultSort`.
* `defaultSort` determines which documents MongoDB returns when you use populate's `limit` or `perDocumentLimit` options.

Mongoose skips `defaultSort` for [tailable cursors](https://www.mongodb.com/docs/manual/core/tailable-cursors/), because MongoDB does not support sorting tailable cursors.
Mongoose also skips `defaultSort` for queries with [`$near` or `$nearSphere`](https://www.mongodb.com/docs/manual/reference/operator/query/near/) conditions, so those queries return results sorted by distance.

`defaultSort` can cause performance issues for queries on non-selective filters.
For example, without a `defaultSort`, `Model.findOne()` with no filter simply finds the first document in the collection.
With a `defaultSort`, `Model.findOne()` with no filter needs to sort every document in the collection, which can be slow for large collections unless the `defaultSort` is covered by an index.

## With ES6 Classes {#es6-classes}

Schemas have a [`loadClass()` method](api/schema.html#schema_Schema-loadClass)
that you can use to create a Mongoose schema from an [ES6 class](https://thecodebarbarian.com/an-overview-of-es6-classes):

* [ES6 class methods](https://masteringjs.io/tutorials/fundamentals/class#methods) become [Mongoose methods](guide.html#methods)
* [ES6 class statics](https://masteringjs.io/tutorials/fundamentals/class#statics) become [Mongoose statics](guide.html#statics)
* [ES6 getters and setters](https://masteringjs.io/tutorials/fundamentals/class#getterssetters) become [Mongoose virtuals](tutorials/virtuals.html)

Here's an example of using `loadClass()` to create a schema from an ES6 class:

```javascript
class MyClass {
  myMethod() { return 42; }
  static myStatic() { return 42; }
  get myVirtual() { return 42; }
}

const schema = new mongoose.Schema();
schema.loadClass(MyClass);

console.log(schema.methods); // { myMethod: [Function: myMethod] }
console.log(schema.statics); // { myStatic: [Function: myStatic] }
console.log(schema.virtuals); // { myVirtual: VirtualType { ... } }
```

## Pluggable {#plugins}

Schemas are also [pluggable](plugins.html) which allows us to package up reusable features into
plugins that can be shared with the community or just between your projects.

## Further Reading {#further-reading}

Here's an [alternative introduction to Mongoose schemas](https://masteringjs.io/tutorials/mongoose/schema).

To get the most out of MongoDB, you need to learn the basics of MongoDB schema design.
SQL schema design (third normal form) was designed to [minimize storage costs](https://en.wikipedia.org/wiki/Third_normal_form),
whereas MongoDB schema design is about making common queries as fast as possible.
The [*6 Rules of Thumb for MongoDB Schema Design* blog series](https://www.mongodb.com/blog/post/6-rules-of-thumb-for-mongodb-schema-design-part-1)
is an excellent resource for learning the basic rules for making your queries
fast.

Users looking to master MongoDB schema design in Node.js should look into
[*The Little MongoDB Schema Design Book*](http://bit.ly/mongodb-schema-design)
by Christian Kvalheim, the original author of the [MongoDB Node.js driver](http://npmjs.com/package/mongodb).
This book shows you how to implement performant schemas for a laundry list
of use cases, including e-commerce, wikis, and appointment bookings.

## Next Up {#next}

Now that we've covered `Schemas`, let's take a look at [SchemaTypes](schematypes.html).
