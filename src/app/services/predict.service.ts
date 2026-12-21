import { webRuntime } from '../data/web-runtime';
import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ForecastData } from '../components/models';
import { defer, map, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class PredictService {
  private backendUrl = 'http://localhost:3223/predict';

  constructor(private http: HttpClient) {}

  /** Get projection data using ARIMA machine learning model.
   * @param data - Array of numbers to predict
   * @param monthsToPredict - Number of next N months to predict. Default = 5
   * 
   * @returns ForecastData - Object with forecast data as an Observable
   */
  getPrediction(data: number[], monthsToPredict: number = 5): Observable<ForecastData> {
    const payload = { data, monthsToPredict };
    const calculateForecast = window.electronAPI?.calculateForecast;
    if (calculateForecast) {
      return defer(() => calculateForecast(payload)).pipe(map(result => {
        if ('error' in result) throw new Error(result.error);
        return result;
      }));
    }

    const web = webRuntime();
    if (web) return defer(() => web.forecast(payload));

    return this.http.post<ForecastData>(this.backendUrl, payload);
  }
}
