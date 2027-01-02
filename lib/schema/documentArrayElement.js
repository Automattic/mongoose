/*!
 * Module dependencies.
 */

'use strict';

const CastError = require('../error/cast');
const MongooseError = require('../error/mongooseError');
const SchemaType = require('../schemaType');
const SchemaSubdocument = require('./subdocument');
const getConstructor = require('../helpers/discriminator/getConstructor');
const handleSpreadDoc = require('../helpers/document/handleSpreadDoc');
const utils = require('../utils');

/**
 * DocumentArrayElement SchemaType constructor. Mongoose calls this internally when you define a new document array in your schema.
 *
 * #### Example:
 *     const schema = new Schema({ users: [{ name: String }] });
 *     schema.path('users.$'); // SchemaDocumentArrayElement with schema `new Schema({ name: String })`
 *
 * @param {string} path
 * @param {Schema} schema
 * @param {object} options
 * @param {Schema} parentSchema
 * @inherits SchemaType
 * @api public
 */

function SchemaDocumentArrayElement(path, schema, options, parentSchema) {
  this.$parentSchemaType = options?.$parentSchemaType;
  if (!this.$parentSchemaType) {
    throw new MongooseError('Cannot create DocumentArrayElement schematype without a parent');
  }
  delete options.$parentSchemaType;

  SchemaType.call(this, path, options, 'DocumentArrayElement', parentSchema);

  this.$isMongooseDocumentArrayElement = true;
  this.Constructor = options?.Constructor;
  this.schema = schema;
}

/**
 * This schema type's name, to defend against minifiers that mangle
 * function names.
 *
 * @api public
 */
SchemaDocumentArrayElement.schemaName = 'DocumentArrayElement';

SchemaDocumentArrayElement.defaultOptions = {};

/**
 * Sets a default option for all SchemaDocumentArrayElement instances.
 *
 * #### Example:
 *
 *     // Make all document array elements have option `_id` equal to false.
 *     mongoose.Schema.Types.DocumentArrayElement.set('_id', false);
 *
 * @param {string} option The name of the option you'd like to set
 * @param {any} value The value of the option you'd like to set.
 * @return {void}
 * @function set
 * @static
 * @api public
 */

SchemaDocumentArrayElement.set = SchemaType.set;

/**
 * Attaches a getter for all DocumentArrayElement instances
 *
 * @param {Function} getter
 * @return {this}
 * @function get
 * @static
 * @api public
 */

SchemaDocumentArrayElement.get = SchemaType.get;

/*!
 * Inherits from SchemaType.
 */
SchemaDocumentArrayElement.prototype = Object.create(SchemaType.prototype);
SchemaDocumentArrayElement.prototype.constructor = SchemaDocumentArrayElement;

/**
 * Casts `val` for DocumentArrayElement.
 *
 * @param {object} value to cast
 * @api private
 */

SchemaDocumentArrayElement.prototype.cast = function(value, doc, init, prev, options) {
  // With `doc.set('arr.1', obj)`, `options.path` is the path of this element. Create the subdocument
  // with its array and index, otherwise later changes to it are tracked underneath the wrong path.
  const lastDot = options?.path?.lastIndexOf('.') ?? -1;
  const array = lastDot === -1 ? null : doc?.$__getValue(options.path.slice(0, lastDot));
  if (init || Array.isArray(value) || !utils.isMongooseDocumentArray(array)) {
    return this.$parentSchemaType.cast(value, doc, init, prev, options)[0];
  }

  const index = +options.path.slice(lastDot + 1);
  value = handleSpreadDoc(value, true);
  // Keep the subdocument if it belongs to this array. If it is also at another position, copy it.
  if (value.__parentArray === array && [-1, index].includes(array.indexOf(value))) {
    value.$setIndex(index);
    return value;
  }

  const Constructor = getConstructor(this.Constructor, value);
  try {
    return new Constructor(value, array, undefined, undefined, index);
  } catch (error) {
    throw new CastError('embedded', value, options.path, error, this);
  }
};

/**
 * Async validation on this individual array element
 *
 * @api public
 */

SchemaDocumentArrayElement.prototype.doValidate = async function doValidate(value, scope, options) {
  const Constructor = getConstructor(this.Constructor, value);

  if (value && !(value instanceof Constructor)) {
    value = new Constructor(value, scope, null, null, options?.index ?? null);
  }

  // The parent document array validates each of its subdocuments, so when it
  // already did, this element's own validators are all that is left to run.
  if (options?.skipSubdocumentValidation) {
    if (options.skipSchemaValidators) {
      return;
    }
    return SchemaType.prototype.doValidate.call(this, value, scope, options);
  }

  return SchemaSubdocument.prototype.doValidate.call(this, value, scope, options);
};

/**
 * Synchronous validation on this individual array element
 *
 * @api private
 */

SchemaDocumentArrayElement.prototype.doValidateSync = function doValidateSync(value, scope, options) {
  const Constructor = getConstructor(this.Constructor, value);

  if (value && !(value instanceof Constructor)) {
    value = new Constructor(value, scope, null, null, options?.index ?? null);
  }

  if (options?.skipSubdocumentValidation) {
    if (options.skipSchemaValidators) {
      return;
    }
    return SchemaType.prototype.doValidateSync.call(this, value, scope, options);
  }

  return SchemaSubdocument.prototype.doValidateSync.call(this, value, scope, options);
};

/**
 * Clone the current SchemaType
 *
 * @return {DocumentArrayElement} The cloned instance
 * @api private
 */

SchemaDocumentArrayElement.prototype.clone = function() {
  // This schematype takes the subdocument schema where `SchemaType` takes the
  // options, so it cannot go through `SchemaType.prototype.clone()`: the
  // arguments would land in the wrong parameters and `$parentSchemaType` would
  // never reach the constructor.
  const options = Object.assign({}, this.options, {
    $parentSchemaType: this.$parentSchemaType,
    Constructor: this.Constructor
  });
  const schematype = new this.constructor(
    this.path,
    this.schema,
    options,
    this.parentSchema
  );
  schematype.validators = this.validators.slice();
  if (this.requiredValidator !== undefined) {
    schematype.requiredValidator = this.requiredValidator;
  }
  if (this.allowNullValidator !== undefined) {
    schematype.allowNullValidator = this.allowNullValidator;
  }

  return schematype;
};

/*!
 * Module exports.
 */

module.exports = SchemaDocumentArrayElement;
