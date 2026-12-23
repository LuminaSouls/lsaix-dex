import './src/polyfills'; // crypto.getRandomValues — before anything else
import { registerRootComponent } from 'expo';
import App from './App';
registerRootComponent(App);
